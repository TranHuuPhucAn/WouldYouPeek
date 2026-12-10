begin;

alter table private.session_commands drop constraint session_commands_operation_check;
alter table private.session_commands add constraint session_commands_operation_check check (
  operation in ('start', 'selected-start', 'playlist-start', 'answer', 'advance',
                'end', 'scenario-replay', 'playlist-replay', 'resume')
);
create index session_commands_by_activity
  on private.session_commands (session_id, created_at desc);

create function public.record_session_resume(
  p_session_id uuid, p_request_id uuid, p_expected_revision integer
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.require_verified_user();
  payload jsonb := jsonb_build_object('sessionId', p_session_id, 'expectedRevision', p_expected_revision);
  replay jsonb;
  snapshot jsonb;
begin
  if p_request_id is null or p_expected_revision is null or p_expected_revision < 0 then
    raise exception using errcode = 'P0001', message = 'INVALID_REQUEST';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text, 0));
  replay := private.match_session_command(actor, p_request_id, 'resume', payload);
  if replay is not null then return replay; end if;
  snapshot := private.read_session_snapshot(p_session_id);
  -- Resume always opens the current checkpoint, including from a stale tab.
  insert into private.session_commands
    (user_id, request_id, operation, payload, payload_fingerprint, session_id, resulting_revision)
  select actor, p_request_id, 'resume', payload, md5(payload::text), p_session_id, (snapshot->>'revision')::integer
  where snapshot->>'status' = 'in_progress';
  return jsonb_build_object('session', snapshot, 'replayed', false);
end $$;

grant create on schema public to wyp_rpc;
alter function public.record_session_resume(uuid, uuid, integer) owner to wyp_rpc;
revoke create on schema public from wyp_rpc;
revoke all on function public.record_session_resume(uuid, uuid, integer) from public, anon;
grant execute on function public.record_session_resume(uuid, uuid, integer) to authenticated;

create or replace function public.get_active_training_session() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := private.require_verified_user();
  session_id uuid;
begin
  select id into session_id
  from public.training_sessions s
  where user_id = actor and phase in ('setup', 'review')
  order by greatest(s.updated_at, (
    select max(c.created_at) from private.session_commands c
    where c.session_id = s.id and c.user_id = actor
  )) desc, s.created_at desc, s.id desc
  limit 1;
  if not found then return null; end if;
  return private.session_summary(session_id);
end $$;

commit;
