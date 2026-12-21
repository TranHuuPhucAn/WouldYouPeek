begin;

-- OTP sessions alone cannot distinguish signup from recovery. Auth clears the
-- recovery token and creates its session in one transaction. Carry only the
-- account ID between those events, never a token, password or signing key.
create table private.password_recoveries (
  user_id uuid primary key references public.profiles(user_id) on delete cascade,
  session_id uuid not null,
  expires_at timestamptz not null
);
alter table private.password_recoveries enable row level security;
alter table private.password_recoveries force row level security;
revoke all on private.password_recoveries from public, anon, authenticated;
grant select, insert, update on private.password_recoveries to wyp_auth_sync;
grant select, delete on private.password_recoveries to wyp_rpc;
create policy recovery_sync on private.password_recoveries to wyp_auth_sync
  using (true) with check (true);
create policy recovery_session on private.password_recoveries to wyp_rpc
  using (user_id = (select private.current_user_id()) and
         session_id = (current_setting('request.jwt.claims', true)::jsonb->>'session_id')::uuid);

grant create on schema private to wyp_auth_sync;
create function private.record_password_recovery() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'users' then
    perform set_config('wyp.recovering_user', new.id::text, true);
  elsif current_setting('wyp.recovering_user', true) = new.user_id::text then
    insert into private.password_recoveries (user_id, session_id, expires_at)
    values (new.user_id, new.id, now() + interval '15 minutes')
    on conflict (user_id) do update set
      session_id = excluded.session_id, expires_at = excluded.expires_at;
    perform set_config('wyp.recovering_user', '', true);
  end if;
  return new;
end;
$$;
alter function private.record_password_recovery() owner to wyp_auth_sync;
revoke all on function private.record_password_recovery() from public, anon, authenticated;
revoke create on schema private from wyp_auth_sync;
create trigger on_password_recovery after update of recovery_token on auth.users
  for each row when (old.recovery_token <> '' and new.recovery_token = ''
    and old.encrypted_password is not distinct from new.encrypted_password
    and old.confirmation_token is not distinct from new.confirmation_token)
  execute function private.record_password_recovery();
create trigger on_recovery_session after insert on auth.sessions
  for each row execute function private.record_password_recovery();

-- Rendering is read-only. A single DELETE wins even across simultaneous posts.
grant create on schema public to wyp_rpc;
create function public.password_recovery(p_consume boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare actor uuid := private.require_verified_user();
begin
  if p_consume then
    delete from private.password_recoveries where user_id = actor and expires_at > now();
    return found;
  end if;
  return exists(select 1 from private.password_recoveries where user_id = actor and expires_at > now());
end;
$$;
alter function public.password_recovery(boolean) owner to wyp_rpc;
revoke all on function public.password_recovery(boolean) from public, anon, authenticated;
grant execute on function public.password_recovery(boolean) to authenticated;
revoke create on schema public from wyp_rpc;
commit;
