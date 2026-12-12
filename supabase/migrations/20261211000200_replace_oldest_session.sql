begin;

-- Keep only the identifiers of retired start requests. Their session snapshots,
-- saved choices and command payloads are removed by the normal cascades.
create table private.retired_session_starts (
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  primary key (user_id, request_id)
);
alter table private.retired_session_starts enable row level security;
alter table private.retired_session_starts force row level security;
revoke all on private.retired_session_starts from public, anon, authenticated;
grant select, insert on private.retired_session_starts to wyp_rpc;
create policy retired_starts_read on private.retired_session_starts for select to wyp_rpc
  using (user_id = (select private.current_user_id()));
create policy retired_starts_insert on private.retired_session_starts for insert to wyp_rpc
  with check (user_id = (select private.current_user_id()));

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
      or receipt.payload_fingerprint <> md5(p_payload::text) then
    raise exception using errcode = 'P0001', message = 'IDEMPOTENCY_CONFLICT';
  end if;
  result := jsonb_build_object('session', private.read_session_snapshot(receipt.session_id), 'replayed', true);
  if p_operation in ('start','selected-start','playlist-start') then
    result := result || jsonb_build_object('created', receipt.created_session);
  end if;
  return result;
end $$;

grant delete on public.training_sessions to wyp_rpc;
create policy sessions_rpc_replace on public.training_sessions for delete to wyp_rpc
  using (user_id = (select private.current_user_id()) and phase in ('setup','review'));

-- All fresh starts (including Replay) reach this trigger after checking their
-- request receipt. Cascades remove only this run's items, answers and receipts.
create or replace function private.check_session_capacity() returns trigger
language plpgsql set search_path = '' as $$
declare
  oldest uuid;
  confirmed text := nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-replace-session';
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 0));
  if (select count(*) from public.training_sessions
      where user_id = new.user_id and phase in ('setup','review')) < 50 then
    return new;
  end if;
  select id into strict oldest from public.training_sessions
    where user_id = new.user_id and phase in ('setup','review')
    order by created_at, id limit 1;
  if confirmed is distinct from oldest::text then
    raise exception using errcode = 'P0001', message = 'SESSION_LIMIT_REACHED',
      detail = jsonb_build_object('activeSession', private.session_summary(oldest))::text;
  end if;
  insert into private.retired_session_starts (user_id, request_id)
    select user_id, request_id from private.session_commands
    where session_id = oldest and user_id = new.user_id
      and operation in ('start','selected-start','playlist-start','scenario-replay','playlist-replay');
  delete from public.training_sessions where id = oldest and user_id = new.user_id;
  if not found then raise exception 'Replacement failed'; end if;
  return new;
end $$;
commit;
