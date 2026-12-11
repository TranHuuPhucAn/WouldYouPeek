begin;

alter table public.training_sessions add column waiting_for_scenario boolean not null default false;
grant update (waiting_for_scenario) on public.training_sessions to wyp_rpc;

create or replace function private.active_scenario_session(p_user uuid, p_scenario text, p_exclude uuid default null) returns uuid
language sql stable set search_path = '' as $$
  select s.id from public.training_sessions s
  join public.training_session_items i on i.session_id = s.id and i.position = s.current_index
  join public.scenario_versions v on v.id = i.scenario_version_id
  where s.user_id = p_user and s.phase in ('setup','review') and v.scenario_id = p_scenario
    and not s.waiting_for_scenario and s.id is distinct from p_exclude
$$;

-- Starts and advances hold the same player lock. The arriving Playlist saves its
-- position even if the player leaves the resolution screen without choosing.
create or replace function private.check_current_scenario() returns trigger
language plpgsql set search_path = '' as $$
declare
  run_id uuid;
  run_kind text;
  competing uuid;
begin
  if tg_table_name = 'training_session_items' then
    run_id := new.session_id;
  else
    run_id := new.id;
  end if;
  select s.target_kind, private.active_scenario_session(s.user_id, v.scenario_id, s.id)
    into run_kind, competing
    from public.training_sessions s
    join public.training_session_items i on i.session_id = s.id and i.position = s.current_index
    join public.scenario_versions v on v.id = i.scenario_version_id
    where s.id = run_id;
  if competing is not null then
    if run_kind = 'playlist' then
      update public.training_sessions set waiting_for_scenario = true where id = run_id;
    else
      raise exception using errcode = 'P0001', message = 'ACTIVE_SESSION_EXISTS',
        detail = jsonb_build_object('activeSession', private.session_summary(competing))::text;
    end if;
  end if;
  return new;
end $$;

create function private.guard_waiting_scenario() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception using errcode = 'P0001', message = 'SESSION_CONFLICT';
end $$;
revoke all on function private.guard_waiting_scenario() from public, anon, authenticated;
create trigger guard_waiting_scenario before update of phase on public.training_sessions
  for each row when (old.waiting_for_scenario and new.phase = 'review')
  execute function private.guard_waiting_scenario();

-- A waiting run may outlive its competitor. A JSON null owner lets that player
-- continue here without authorizing displacement of any later owner.
alter function private.read_session_snapshot(uuid) rename to session_checkpoint;
create function private.read_session_snapshot(p_session_id uuid) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  snapshot jsonb := private.session_checkpoint(p_session_id);
  owner_info jsonb;
begin
  if exists (select from public.training_sessions where id = p_session_id
      and waiting_for_scenario and phase = 'setup') then
    select jsonb_build_object('id', s.id, 'title', s.target_title, 'revision', s.revision)
      into owner_info from public.training_sessions s
      where s.id = private.active_scenario_session(private.current_user_id(),
        snapshot->'items'->(snapshot->>'currentIndex')::integer->'challenge'->>'id');
    snapshot := snapshot || jsonb_build_object('scenarioOwner', owner_info);
  end if;
  return snapshot;
end $$;
grant create on schema private, public to wyp_rpc;
alter function private.read_session_snapshot(uuid) owner to wyp_rpc;
revoke all on function private.read_session_snapshot(uuid) from public, anon, authenticated;

create function public.resolve_active_scenario(
  p_session_id uuid, p_revision integer, p_owner jsonb, p_action text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.require_verified_user();
  arriving public.training_sessions;
  holder public.training_sessions;
  current_item uuid;
  scenario text;
  expected_owner jsonb := nullif(p_owner, 'null'::jsonb);
begin
  perform pg_advisory_xact_lock(hashtextextended(actor::text, 0));
  select * into arriving from public.training_sessions where id = p_session_id and user_id = actor;
  if not found or arriving.phase <> 'setup' or not arriving.waiting_for_scenario
      or arriving.revision is distinct from p_revision then
    raise exception using errcode='P0001', message='SESSION_CONFLICT';
  end if;
  select v.scenario_id into strict scenario from public.training_session_items i
    join public.scenario_versions v on v.id = i.scenario_version_id
    where i.session_id = arriving.id and i.position = arriving.current_index;
  select * into holder from public.training_sessions where id = private.active_scenario_session(actor, scenario);
  if expected_owner is distinct from (case when holder.id is not null then
      jsonb_build_object('id', holder.id, 'revision', holder.revision) end) then
    raise exception using errcode='P0001', message='SESSION_CONFLICT';
  end if;
  if holder.id is not null and p_action = 'resume' then return holder.id; end if;
  if p_action is distinct from (case when holder.id is null then 'continue' else 'restart' end) then
    raise exception using errcode='P0001', message='INVALID_REQUEST';
  end if;

  if holder.id is not null then
    select id into strict current_item from public.training_session_items
      where session_id = holder.id and position = holder.current_index;
    delete from public.attempts where item_id = current_item and user_id = actor;
    update public.training_sessions set phase = 'setup', waiting_for_scenario = true,
      revision = revision + 1, updated_at = now(),
      replay_revisions = replay_revisions + case when phase = 'review' then 2 else 1 end
      where id = holder.id;
    if holder.target_kind = 'scenario' then
      perform public.end_training_session(holder.id, gen_random_uuid(), holder.revision + 1);
    end if;
  end if;
  update public.training_sessions set waiting_for_scenario = false,
    revision = revision + 1, replay_revisions = replay_revisions + 1, updated_at = now()
    where id = arriving.id;
  return arriving.id;
end $$;
alter function public.resolve_active_scenario(uuid,integer,jsonb,text) owner to wyp_rpc;
create function public.list_active_playlist_scenarios() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', v.scenario_id, 'title', v.challenge->>'title')
    order by s.updated_at desc, s.id), '[]'::jsonb)
  from public.training_sessions s
  join public.training_session_items i on i.session_id = s.id and i.position = s.current_index
  join public.scenario_versions v on v.id = i.scenario_version_id
  where s.user_id = (select private.require_verified_user()) and s.target_kind = 'playlist'
    and s.phase in ('setup', 'review') and not s.waiting_for_scenario
$$;
alter function public.list_active_playlist_scenarios() owner to wyp_rpc;
revoke all on function public.list_active_playlist_scenarios() from public, anon;
grant execute on function public.list_active_playlist_scenarios() to authenticated;
revoke create on schema private, public from wyp_rpc;
revoke all on function public.resolve_active_scenario(uuid,integer,jsonb,text) from public, anon;
grant execute on function public.resolve_active_scenario(uuid,integer,jsonb,text) to authenticated;

commit;
