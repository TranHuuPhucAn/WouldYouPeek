begin;
grant create on schema public to wyp_rpc;

create function public.list_replay_items() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := private.require_verified_user();
begin
  return (
    with completed as (
      select target_playlist_id, max(completed_at) as latest_completion
      from public.training_sessions
      where user_id = actor and phase = 'completed' and target_kind = 'playlist'
      group by target_playlist_id
    ), items as (
      select 'scenario' as kind, s.id, s.title, a.latest_choice as qualified_at
      from private.answered_scenarios(actor) a
      join public.scenarios s on s.id = a.scenario_id
      where private.scenario_publicly_available(s.id)
      union all
      select 'playlist', p.id::text, v.title, c.latest_completion
      from completed c
      join public.playlists p on p.id = c.target_playlist_id
      join private.playlist_versions v on v.id = p.current_version
      where private.playlist_publication_available(v.id)
    )
    select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'id', id, 'title', title)
      order by qualified_at desc, kind, id), '[]'::jsonb) from items
  );
end $$;
alter function public.list_replay_items() owner to wyp_rpc;
revoke all on function public.list_replay_items() from public, anon;
grant execute on function public.list_replay_items() to authenticated;

alter table private.session_commands drop constraint session_commands_operation_check;
alter table private.session_commands add constraint session_commands_operation_check check
  (operation in ('start','selected-start','playlist-start','answer','advance','end','scenario-replay','playlist-replay'));

create function public.replay_library_item(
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
  if p_kind = 'playlist' then
    receipt := private.start_playlist_session(gen_random_uuid(), playlist_id, publication);
  else
    receipt := private.start_target_session(gen_random_uuid(), target, false);
  end if;
  session_id := (receipt #>> '{session,id}')::uuid;
  insert into private.session_commands(user_id,request_id,operation,payload,payload_fingerprint,session_id,resulting_revision,created_session)
    values(actor,p_request_id,operation,payload,md5(payload::text),session_id,0,true);
  return receipt->'session';
end $$;
alter function public.replay_library_item(text,text,uuid,uuid,integer) owner to wyp_rpc;
revoke all on function public.replay_library_item(text,text,uuid,uuid,integer) from public, anon;
grant execute on function public.replay_library_item(text,text,uuid,uuid,integer) to authenticated;

create or replace function public.replay_answered_scenario(
  p_scenario_id text, p_request_id uuid, p_active_id uuid default null, p_revision integer default null
) returns jsonb language sql security definer set search_path = '' as $$
  select public.replay_library_item('scenario', p_scenario_id, p_request_id, p_active_id, p_revision)
$$;

revoke create on schema public from wyp_rpc;
commit;
