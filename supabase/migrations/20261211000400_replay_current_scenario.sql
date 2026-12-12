begin;

-- Replays advance the optimistic revision while returning to an earlier checkpoint.
alter table public.training_sessions add column replay_revisions integer not null default 0
  check (replay_revisions >= 0);
grant update (created_at, replay_revisions) on public.training_sessions to wyp_rpc;
grant delete on public.attempts to wyp_rpc;
create policy attempts_rpc_restart on public.attempts for delete to wyp_rpc
  using (user_id = (select private.current_user_id()) and exists (
    select from public.training_sessions s join public.training_session_items i
      on i.session_id = s.id and i.position = s.current_index
    where i.id = attempts.item_id and s.phase in ('setup','review')
  ));

create or replace function private.read_session_snapshot(p_session_id uuid) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare s public.training_sessions;items jsonb;begin
 select * into s from public.training_sessions where id=p_session_id and user_id=private.current_user_id();if not found then raise exception using errcode='P0001',message='SESSION_NOT_FOUND';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'position',i.position,'challenge',v.challenge,'answer',case when a.id is null then null else jsonb_build_object('id',a.id,'answeredAt',a.answered_at,'result',a.answer) end) order by i.position),'[]'::jsonb) into items
 from public.training_session_items i join public.scenario_versions v on v.id=i.scenario_version_id left join public.attempts a on a.item_id=i.id and a.user_id=private.current_user_id() where i.session_id=p_session_id and i.user_id=private.current_user_id();
 return jsonb_build_object('id',s.id,'status',case when s.phase in ('completed','ended') then s.phase else 'in_progress' end,'phase',s.phase,'revision',s.revision,'currentIndex',s.current_index,'createdAt',s.created_at,'updatedAt',s.updated_at,'completedAt',s.completed_at,'endedAt',s.ended_at,'items',items,'target',private.session_target(s.target_kind,s.target_scenario_id,s.target_playlist_id),'title',s.target_title)
 ||case when s.replay_revisions > 0 then jsonb_build_object('replayRevisions',s.replay_revisions) else '{}'::jsonb end
 ||case when s.target_kind='playlist' then jsonb_build_object('playlist',s.target_playlist_metadata) else '{}'::jsonb end;
end $$;

create or replace function private.validate_session_end() returns trigger
language plpgsql set search_path='' as $$
declare total integer; answered integer; expected integer; prefix_ok boolean; last_answer timestamptz;
begin
 if old.phase='ended' and new is distinct from old then
  raise exception using errcode='P0001',message='IMMUTABLE_RECORD';
 end if;
 if new.phase<>'ended' or old.phase='ended' then return new; end if;
 if old.phase not in ('setup','review') or new.revision<>old.revision+1 then
  raise exception using errcode='P0001',message='SESSION_CONFLICT';
 end if;
 expected:=old.current_index+(case when old.phase='review' then 1 else 0 end);
 select count(*)::integer,count(a.id)::integer,
   coalesce(bool_and((a.id is not null)=(i.position<expected)),false),max(a.answered_at)
 into total,answered,prefix_ok,last_answer
 from public.training_session_items i left join public.attempts a on a.item_id=i.id and a.user_id=new.user_id
 where i.session_id=new.id and i.user_id=new.user_id;
 if total<1 or answered>=total or answered<>expected or not prefix_ok
   or old.revision-old.replay_revisions<>2*old.current_index+(case when old.phase='review' then 1 else 0 end)
   or new.ended_at is null or new.ended_at<old.updated_at
   or (last_answer is not null and new.ended_at<last_answer) then
  raise exception using errcode='P0001',message='SESSION_CONFLICT';
 end if;
 return new;
end $$;

create or replace function public.replay_library_item(
  p_kind text, p_id text, p_request_id uuid, p_active_id uuid default null, p_revision integer default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.require_verified_user();
  active public.training_sessions;
  last_item uuid;
  current_item uuid;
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
        or (p_kind = 'scenario' and id = private.active_scenario_session(actor, p_id))) for update;
  if found then
    -- A fully answered run is completed by advancing its final review.
    select i.id into last_item from public.training_session_items i
      where i.session_id = active.id and i.position = active.current_index and active.phase = 'review'
      and not exists(select 1 from public.training_session_items later where later.session_id = active.id and later.position > i.position);
    if active.id is distinct from p_active_id or active.revision is distinct from p_revision then
      return jsonb_build_object('id', active.id, 'title', active.target_title, 'revision', active.revision, 'fullyAnswered', last_item is not null);
    end if;
    if p_kind = 'scenario' then
      select i.id into strict current_item from public.training_session_items i
        where i.session_id = active.id and position = active.current_index;
      delete from public.attempts where item_id = current_item and user_id = actor;
      update public.training_sessions
        set phase = 'setup', revision = revision + 1, updated_at = now(),
            replay_revisions = replay_revisions + case when phase = 'review' then 2 else 1 end,
            created_at = case when target_kind = 'scenario' then now() else created_at end
        where id = active.id;
      insert into private.session_commands
        (user_id, request_id, operation, payload, payload_fingerprint, session_id, resulting_revision, created_session)
        values (actor, p_request_id, operation, payload, md5(payload::text), active.id, active.revision + 1, false);
      return private.read_session_snapshot(active.id);
    end if;
    if last_item is null then
      perform public.end_training_session(active.id, gen_random_uuid(), active.revision);
    else
      perform public.advance_training_session(active.id, last_item, gen_random_uuid(), active.revision);
    end if;
  elsif p_kind = 'scenario' and p_active_id is not null then
    raise exception using errcode='P0001', message='SESSION_CONFLICT';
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

create or replace function public.list_replay_items() returns jsonb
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
    select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'id', items.id, 'title', title)
      || case when active.id is null then '{}'::jsonb else jsonb_build_object('active',
        jsonb_build_object('id', active.id, 'revision', active.revision)) end
      order by qualified_at desc, kind, items.id), '[]'::jsonb) from items
    left join public.training_sessions active on kind = 'scenario'
      and active.id = private.active_scenario_session(actor, items.id)
  );
end $$;

commit;
