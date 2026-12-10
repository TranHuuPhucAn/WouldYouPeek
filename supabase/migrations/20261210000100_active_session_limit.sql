begin;
grant create on schema public, private to wyp_rpc;

-- The old index guarantees that all existing players fit the new limit.
drop index public.one_active_session_per_user;
create index active_sessions_by_player on public.training_sessions(user_id)
  where phase in ('setup','review');

create function private.active_scenario_session(p_user uuid, p_scenario text) returns uuid
language sql stable set search_path = '' as $$
  select s.id from public.training_sessions s
  join public.training_session_items i on i.session_id = s.id and i.position = s.current_index
  join public.scenario_versions v on v.id = i.scenario_version_id
  where s.user_id = p_user and s.phase in ('setup','review') and v.scenario_id = p_scenario
$$;

create function private.check_session_capacity() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 0));
  if (select count(*) from public.training_sessions
      where user_id = new.user_id and phase in ('setup','review')) >= 50 then
    raise exception using errcode = 'P0001', message = 'SESSION_LIMIT_REACHED';
  end if;
  return new;
end $$;
create trigger check_session_capacity before insert on public.training_sessions
  for each row when (new.phase in ('setup','review')) execute function private.check_session_capacity();

-- Starts insert the frozen items after the session. Advances move the current
-- index onto an existing item. Both operations already hold the player's lock.
create function private.check_current_scenario() returns trigger
language plpgsql set search_path = '' as $$
declare
  run_id uuid;
  competing uuid;
begin
  if tg_table_name = 'training_session_items' then
    run_id := new.session_id;
  else
    run_id := new.id;
  end if;
  select other.id into competing
    from public.training_sessions current_run
    join public.training_session_items item on item.session_id = current_run.id and item.position = current_run.current_index
    join public.scenario_versions version on version.id = item.scenario_version_id
    join public.training_sessions other on other.user_id = current_run.user_id and other.id <> current_run.id
    join public.training_session_items other_item on other_item.session_id = other.id and other_item.position = other.current_index
    join public.scenario_versions other_version on other_version.id = other_item.scenario_version_id
    where current_run.id = run_id and other.phase in ('setup','review') and other_version.scenario_id = version.scenario_id;
  if found then
    raise exception using errcode = 'P0001', message = 'ACTIVE_SESSION_EXISTS',
      detail = jsonb_build_object('activeSession', private.session_summary(competing))::text;
  end if;
  return new;
end $$;
create trigger check_first_scenario after insert on public.training_session_items
  for each row when (new.position = 0) execute function private.check_current_scenario();
create trigger check_next_scenario after update of current_index on public.training_sessions
  for each row when (new.phase in ('setup','review') and new.current_index is distinct from old.current_index)
  execute function private.check_current_scenario();

create function public.get_active_scenario_session(p_scenario_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare run_id uuid := private.active_scenario_session(private.require_verified_user(), p_scenario_id);
begin
  if run_id is null then return null; end if;
  return private.session_summary(run_id);
end $$;
alter function private.active_scenario_session(uuid,text) owner to wyp_rpc;
revoke all on function private.active_scenario_session(uuid,text), private.check_session_capacity(),
  private.check_current_scenario() from public, anon, authenticated;
alter function public.get_active_scenario_session(text) owner to wyp_rpc;
revoke all on function public.get_active_scenario_session(text) from public, anon;
grant execute on function public.get_active_scenario_session(text) to authenticated;

create or replace function private.start_target_session(p_request_id uuid,p_target jsonb,p_legacy boolean) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare actor uuid:=private.require_verified_user(); s public.training_sessions; scenario public.scenarios; replay jsonb; created boolean:=false;
  payload jsonb; operation text; count_items integer; target_kind text; target_id text; lock_id text;
begin
  if p_request_id is null or p_legacy is null then raise exception using errcode='P0001',message='INVALID_REQUEST'; end if;
  target_kind:=p_target->>'kind';
  if target_kind='demo' and private.creator_object(p_target,array['kind']) then target_id:=null;
  elsif target_kind='scenario' and private.creator_object(p_target,array['kind','scenarioId']) and jsonb_typeof(p_target->'scenarioId')='string' and private.is_catalogue_scenario_id(p_target->>'scenarioId') then target_id:=p_target->>'scenarioId';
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

create or replace function private.start_playlist_session(p_request_id uuid,p_playlist_id uuid,p_expected_publication_version uuid) returns jsonb language plpgsql set search_path='' as $$
declare actor uuid:=private.require_verified_user();s public.training_sessions;p public.playlists;v private.playlist_versions;payload jsonb;replay jsonb;created boolean:=false;begin
 if p_request_id is null or p_playlist_id is null or p_expected_publication_version is null then raise exception using errcode='P0001',message='INVALID_REQUEST';end if;
 payload:=jsonb_build_object('target',jsonb_build_object('kind','playlist','playlistId',p_playlist_id),'expectedPublicationVersion',p_expected_publication_version);
 perform pg_advisory_xact_lock(hashtextextended(actor::text,0));replay:=private.match_session_command(actor,p_request_id,'playlist-start',payload);if replay is not null then return replay;end if;
 select * into s from public.training_sessions
   where user_id = actor and target_playlist_id = p_playlist_id and phase in ('setup','review');
 if not found then
  perform pg_advisory_xact_lock(hashtextextended('playlist:'||p_playlist_id::text,7));
  select * into p from public.playlists where id=p_playlist_id and is_published;
  if not found then raise exception using errcode='P0001',message='PLAYLIST_UNAVAILABLE';end if;
  select * into strict v from private.playlist_versions where id=p.current_version;
  perform private.lock_playlist_scenarios(v.content);
  if not private.playlist_publication_available(v.id) then raise exception using errcode='P0001',message='PLAYLIST_UNAVAILABLE';end if;
  if p.current_version is distinct from p_expected_publication_version then raise exception using errcode='P0001',message='PLAYLIST_CHANGED';end if;
  insert into public.training_sessions(user_id,target_kind,target_title,target_playlist_id,target_playlist_version_id,target_playlist_metadata)
  values(actor,'playlist',v.title,p.id,v.id,jsonb_build_object('publicationVersion',v.id,'credit',v.credit,'players',v.players)) returning * into s;
  insert into public.training_session_items(session_id,user_id,position,scenario_version_id) select s.id,actor,i.position,i.scenario_version_id from private.playlist_version_items i where i.publication_id=v.id order by i.position;
  created:=true;
 end if;
 insert into private.session_commands(user_id,request_id,operation,payload,payload_fingerprint,session_id,resulting_revision,created_session) values(actor,p_request_id,'playlist-start',payload,md5(payload::text),s.id,s.revision,created);
 return jsonb_build_object('session',private.read_session_snapshot(s.id),'created',created,'replayed',false);
end $$;

create or replace function public.replay_library_item(
  p_kind text, p_id text, p_request_id uuid, p_active_id uuid default null, p_revision integer default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.require_verified_user();
  active public.training_sessions;
  last_item uuid;
  target jsonb;
  operation text;
  playlist_id uuid;
  publication uuid;
  payload jsonb;
  receipt jsonb;
  session_id uuid;
begin
  if p_request_id is null or (p_active_id is null) <> (p_revision is null) or p_revision < 0 then
    raise exception using errcode='P0001', message='INVALID_REQUEST';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text, 0));
  if p_kind = 'playlist' then
    playlist_id := p_id::uuid;
    target := jsonb_build_object('kind', 'playlist', 'playlistId', playlist_id);
    operation := 'playlist-replay';
  elsif p_kind = 'scenario' then
    target := jsonb_build_object('kind', 'scenario', 'scenarioId', p_id);
    operation := 'scenario-replay';
  else
    raise exception using errcode='P0001', message='INVALID_REQUEST';
  end if;
  payload := jsonb_build_object('target', target, 'activeId', p_active_id, 'revision', p_revision);
  receipt := private.match_session_command(actor, p_request_id, operation, payload);
  if receipt is not null then return receipt->'session'; end if;

  if p_kind = 'playlist' then
    select p.current_version into publication from public.playlists p
      where p.id = playlist_id and private.playlist_publication_available(p.current_version)
      and exists(select 1 from public.training_sessions s where s.user_id = actor
        and s.target_playlist_id = p.id and s.phase = 'completed');
    if not found then
      raise exception using errcode='P0001', message='PLAYLIST_UNAVAILABLE';
    end if;
  elsif not exists(select 1 from private.answered_scenarios(actor) where scenario_id = p_id)
    or not private.scenario_publicly_available(p_id) then
    raise exception using errcode='P0001', message='SCENARIO_UNAVAILABLE';
  end if;
  select * into active from public.training_sessions
    where user_id = actor and phase in ('setup','review')
      and ((p_kind = 'playlist' and target_playlist_id = playlist_id)
        or (p_kind = 'scenario' and target_scenario_id = p_id)) for update;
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
  if p_kind = 'playlist' then
    receipt := private.start_playlist_session(gen_random_uuid(), playlist_id, publication);
  else
    receipt := private.start_target_session(gen_random_uuid(), target, false);
  end if;
  if not (receipt->>'created')::boolean then
    raise exception using errcode='P0001', message='ACTIVE_SESSION_EXISTS';
  end if;
  session_id := (receipt #>> '{session,id}')::uuid;
  insert into private.session_commands(user_id,request_id,operation,payload,payload_fingerprint,session_id,resulting_revision,created_session)
    values(actor,p_request_id,operation,payload,md5(payload::text),session_id,0,true);
  return receipt->'session';
end $$;

revoke create on schema public, private from wyp_rpc;
commit;
