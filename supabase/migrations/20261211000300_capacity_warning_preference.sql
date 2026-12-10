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

create or replace function private.check_session_capacity() returns trigger
language plpgsql set search_path = '' as $$
declare
  oldest uuid;
  headers jsonb := nullif(current_setting('request.headers', true), '')::jsonb;
  confirmed text := headers ->> 'x-replace-session';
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
  if confirmed is not null and headers ->> 'x-remember-replacement' = 'true' then
    update public.profiles set automatic_replacement = true where user_id = new.user_id;
  end if;
  return new;
end $$;
commit;
