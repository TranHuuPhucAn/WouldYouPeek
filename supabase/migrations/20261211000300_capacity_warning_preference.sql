begin;

alter table public.profiles add column automatic_replacement boolean not null default false;
grant update (automatic_replacement) on public.profiles to wyp_rpc;

grant create on schema public to wyp_rpc;
create function public.restore_capacity_warnings() returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := private.require_verified_user();
begin
  perform pg_advisory_xact_lock(hashtextextended(viewer::text, 0));
  update public.profiles set automatic_replacement = false where user_id = viewer;
  return found;
end $$;
alter function public.restore_capacity_warnings() owner to wyp_rpc;
revoke create on schema public from wyp_rpc;
revoke all on function public.restore_capacity_warnings() from public, anon, authenticated;
grant execute on function public.restore_capacity_warnings() to authenticated;

-- NULL distinguishes older receipts, which did not record the named run.
create function private.request_replacement() returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'session', headers ->> 'x-replace-session',
    'remember', case when headers ->> 'x-replace-session' is not null
      and headers ->> 'x-remember-replacement' = 'true' then true end
  ))
  from (select nullif(current_setting('request.headers', true), '')::jsonb as headers) request
$$;
revoke all on function private.request_replacement() from public, anon, authenticated;
grant execute on function private.request_replacement() to wyp_rpc;
alter table private.session_commands add column replacement jsonb;
alter table private.session_commands alter column replacement set default private.request_replacement();

create or replace function private.match_session_command(
  p_user_id uuid, p_request_id uuid, p_operation text, p_payload jsonb
) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  receipt private.session_commands;
  result jsonb;
begin
  if exists (select from private.retired_session_starts
      where user_id = p_user_id and request_id = p_request_id) then
    raise exception using errcode = 'P0001', message = 'SESSION_NOT_FOUND';
  end if;
  select * into receipt from private.session_commands
    where user_id = p_user_id and request_id = p_request_id;
  if not found then return null; end if;
  if receipt.operation <> p_operation or receipt.payload <> p_payload
      or receipt.payload_fingerprint <> md5(p_payload::text)
      or (p_operation in ('start','selected-start','playlist-start','scenario-replay','playlist-replay')
        and case when receipt.replacement is null
          then private.request_replacement() ? 'remember'
          else receipt.replacement <> private.request_replacement()
        end) then
    raise exception using errcode = 'P0001', message = 'IDEMPOTENCY_CONFLICT';
  end if;
  result := jsonb_build_object('session', private.read_session_snapshot(receipt.session_id), 'replayed', true);
  if p_operation in ('start','selected-start','playlist-start') then
    result := result || jsonb_build_object('created', receipt.created_session);
  end if;
  return result;
end $$;

create or replace function private.check_session_capacity() returns trigger
language plpgsql set search_path = '' as $$
declare
  oldest uuid;
  replacement jsonb := private.request_replacement();
  confirmed text := replacement ->> 'session';
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 0));
  if (select count(*) from public.training_sessions
      where user_id = new.user_id and phase in ('setup','review')) >= 50 then
    select id into strict oldest from public.training_sessions
      where user_id = new.user_id and phase in ('setup','review')
      order by created_at, id limit 1;
    if (confirmed is not null and confirmed <> oldest::text)
        or (confirmed is null and not exists (
          select from public.profiles where user_id = new.user_id and automatic_replacement
        )) then
      raise exception using errcode = 'P0001', message = 'SESSION_LIMIT_REACHED',
        detail = jsonb_build_object('activeSession', private.session_summary(oldest))::text;
    end if;
    insert into private.retired_session_starts (user_id, request_id)
      select user_id, request_id from private.session_commands
      where session_id = oldest and user_id = new.user_id
        and operation in ('start','selected-start','playlist-start','scenario-replay','playlist-replay');
    delete from public.training_sessions where id = oldest and user_id = new.user_id;
    if not found then raise exception 'Replacement failed'; end if;
  end if;
  if replacement ? 'remember' then
    update public.profiles set automatic_replacement = true where user_id = new.user_id;
  end if;
  return new;
end $$;
commit;
