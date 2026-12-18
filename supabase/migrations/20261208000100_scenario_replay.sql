begin;
grant create on schema public, private to wyp_rpc;

create function private.answered_scenarios(p_user_id uuid)
returns table (scenario_id text, latest_choice timestamptz)
language sql stable security invoker set search_path = '' as $$
  select v.scenario_id, max(a.answered_at)
  from public.attempts a
  join public.training_session_items i on i.id = a.item_id
  join public.scenario_versions v on v.id = i.scenario_version_id
  where a.user_id = p_user_id
  group by v.scenario_id
$$;
alter function private.answered_scenarios(uuid) owner to wyp_rpc;
revoke all on function private.answered_scenarios(uuid) from public, anon, authenticated;

create function public.list_replay_scenarios() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := private.require_verified_user();
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'title', s.title)
    order by a.latest_choice desc, s.id), '[]'::jsonb)
  from private.answered_scenarios(actor) a join public.scenarios s on s.id = a.scenario_id
  where private.scenario_publicly_available(s.id));
end $$;
alter function public.list_replay_scenarios() owner to wyp_rpc;
revoke all on function public.list_replay_scenarios() from public, anon;
grant execute on function public.list_replay_scenarios() to authenticated;

alter table private.session_commands drop constraint session_commands_operation_check;
alter table private.session_commands add constraint session_commands_operation_check check
  (operation in ('start','selected-start','playlist-start','answer','advance','end','scenario-replay'));

create function public.replay_answered_scenario(
  p_scenario_id text, p_request_id uuid, p_active_id uuid default null, p_revision integer default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.require_verified_user();
  active public.training_sessions;
  last_item uuid;
  target jsonb := jsonb_build_object('kind', 'scenario', 'scenarioId', p_scenario_id);
  payload jsonb := jsonb_build_object('target', target, 'activeId', p_active_id, 'revision', p_revision);
  receipt jsonb;
  session_id uuid;
begin
  if p_request_id is null or (p_active_id is null) <> (p_revision is null) or p_revision < 0 then
    raise exception using errcode='P0001', message='INVALID_REQUEST';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text, 0));
  receipt := private.match_session_command(actor, p_request_id, 'scenario-replay', payload);
  if receipt is not null then return receipt->'session'; end if;

  if not exists(select 1 from private.answered_scenarios(actor) where scenario_id = p_scenario_id)
    or not private.scenario_publicly_available(p_scenario_id) then
    raise exception using errcode='P0001', message='SCENARIO_UNAVAILABLE';
  end if;
  select * into active from public.training_sessions
    where user_id = actor and phase in ('setup','review') for update;
  if found then
    -- A fully answered run is completed by advancing its final review.
    select i.id into last_item from public.training_session_items i
      where i.session_id = active.id and i.position = active.current_index and active.phase = 'review'
      and not exists(select 1 from public.training_session_items later where later.session_id = active.id and later.position > i.position);
    if active.id is distinct from p_active_id or active.revision is distinct from p_revision then
      return jsonb_build_object('id', active.id, 'title', active.target_title, 'revision', active.revision, 'fullyAnswered', last_item is not null);
    end if;
    if last_item is null then
      perform public.end_training_session(active.id, gen_random_uuid(), active.revision);
    else
      perform public.advance_training_session(active.id, last_item, gen_random_uuid(), active.revision);
    end if;
  end if;
  receipt := private.start_target_session(gen_random_uuid(), target, false);
  session_id := (receipt #>> '{session,id}')::uuid;
  insert into private.session_commands(user_id,request_id,operation,payload,payload_fingerprint,session_id,resulting_revision,created_session)
    values(actor,p_request_id,'scenario-replay',payload,md5(payload::text),session_id,0,true);
  return receipt->'session';
end $$;
alter function public.replay_answered_scenario(text,uuid,uuid,integer) owner to wyp_rpc;
revoke all on function public.replay_answered_scenario(text,uuid,uuid,integer) from public, anon;
grant execute on function public.replay_answered_scenario(text,uuid,uuid,integer) to authenticated;
revoke create on schema public, private from wyp_rpc;
commit;
