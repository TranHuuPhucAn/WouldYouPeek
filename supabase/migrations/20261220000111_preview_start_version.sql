-- Preserve the existing selected-start RPC and legacy callers. Preview
-- commands bind the displayed version into the idempotency payload.
create or replace function private.start_target_session(p_request_id uuid,p_target jsonb,p_legacy boolean) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare actor uuid:=private.require_verified_user(); s public.training_sessions; scenario public.scenarios; replay jsonb; created boolean:=false;
  payload jsonb; operation text; count_items integer; target_kind text; target_id text; lock_id text;
begin
  if p_request_id is null or p_legacy is null then raise exception using errcode='P0001',message='INVALID_REQUEST'; end if;
  target_kind:=p_target->>'kind';
  if target_kind='demo' and private.creator_object(p_target,array['kind']) then target_id:=null;
  elsif target_kind = 'scenario'
    and jsonb_typeof(p_target->'scenarioId') = 'string'
    and private.is_catalogue_scenario_id(p_target->>'scenarioId')
    and (private.creator_object(p_target,array['kind','scenarioId'])
      or (private.creator_object(p_target,array['kind','scenarioId','expectedContentVersion'])
        and private.creator_text(p_target->'expectedContentVersion',80)
        and (p_target->>'expectedContentVersion') ~ '^[A-Za-z0-9_.-]+$'))
    then target_id := p_target->>'scenarioId';
  else raise exception using errcode='P0001',message='INVALID_REQUEST'; end if;
  operation:=case when p_legacy then 'start' else 'selected-start' end;
  payload:=case when p_legacy then '{}'::jsonb else jsonb_build_object('target',p_target) end;
  -- Same actor lock as answer/advance; scenario lock is always acquired second.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text,0));
  replay:=private.match_session_command(actor,p_request_id,operation,payload); if replay is not null then return replay; end if;
  if target_kind = 'scenario' then
    select * into s from public.training_sessions
      where id = private.active_scenario_session(actor, target_id);
  else
    select * into s from public.training_sessions
      where user_id = actor and training_sessions.target_kind = 'demo' and phase in ('setup','review');
  end if;
  if s.id is null then
    if target_kind='scenario' then
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('scenario:'||target_id,2));
      select * into scenario from public.scenarios where id=target_id and private.scenario_publicly_available(id);
      if not found then raise exception using errcode='P0001',message='SCENARIO_UNAVAILABLE'; end if;
      -- The publication and the version copied below are protected by the
      -- same lock. Replays of a committed command and resumes use saved data.
      if p_target ? 'expectedContentVersion' and not exists (
        select 1 from public.scenario_versions v
        where v.id = scenario.current_version
          and v.content_version = p_target->>'expectedContentVersion'
      ) then
        raise exception using errcode='P0001', message='SCENARIO_CHANGED';
      end if;
      insert into public.training_sessions(user_id,target_kind,target_scenario_id,target_title) values(actor,'scenario',target_id,scenario.title) returning * into s;
      insert into public.training_session_items(session_id,user_id,position,scenario_version_id) values(s.id,actor,0,scenario.current_version);
    else
      -- Lock the complete intended demo, including unavailable entries; never silently shorten it.
      for lock_id in select id from public.scenarios where is_demo order by id loop
        perform pg_advisory_xact_lock(hashtextextended('scenario:'||lock_id,2));
      end loop;
      if exists(select 1 from public.scenarios where is_demo and not private.scenario_publicly_available(id)) then raise exception using errcode='P0001',message='SCENARIO_UNAVAILABLE';end if;
      insert into public.training_sessions(user_id,target_kind,target_title) values(actor,'demo','Three-scenario demo') returning * into s;
      insert into public.training_session_items(session_id,user_id,position,scenario_version_id)
        select s.id,actor,(row_number() over(order by x.sort_order,x.id)-1)::integer,x.current_version from public.scenarios x where x.is_published and x.is_demo and x.current_version is not null;
      get diagnostics count_items=row_count;
      if count_items=0 then raise exception using errcode='P0001',message='STORAGE_UNAVAILABLE'; end if;
    end if;
    created:=true;
  end if;
  insert into private.session_commands(user_id,request_id,operation,payload,payload_fingerprint,session_id,resulting_revision,created_session)
    values(actor,p_request_id,operation,payload,md5(payload::text),s.id,s.revision,created);
  return jsonb_build_object('session',private.read_session_snapshot(s.id),'created',created,'replayed',false);
end $$;
