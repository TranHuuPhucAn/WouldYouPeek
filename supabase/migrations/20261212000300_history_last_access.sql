begin;

create or replace function public.get_scenario_history() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := private.require_verified_user();
begin
  return (
    with sessions as (
      select s.*, greatest(s.updated_at, (
        select max(c.created_at) from private.session_commands c
        where c.session_id = s.id and c.user_id = actor
      )) as last_access
      from public.training_sessions s where s.user_id = actor
    ), latest_runs as (
      -- Keep each demo run, and only the latest eligible run of each Playlist.
      select distinct on (target_kind, coalesce(target_playlist_id, id)) id, last_access
      from sessions where target_kind <> 'scenario' and phase <> 'ended'
      order by target_kind, coalesce(target_playlist_id, id), created_at desc, id desc
    ), eligible as (
      select
        v.scenario_id, v.challenge, s.id,
        a.id is not null as completed,
        case when s.target_kind = 'scenario' then s.last_access
          when a.id is null then greatest(s.updated_at, (
            select max(visit.created_at) from private.session_commands visit
            where visit.session_id = s.id and visit.operation = 'resume'
              and visit.payload->>'expectedRevision' = s.revision::text
          ))
          else greatest(a.answered_at, (
            -- Use the revision rendered in Play. A different tab may have
            -- advanced again before the visit was recorded.
            select max(visit.created_at)
            from private.session_commands answer
            join private.session_commands visit
              on visit.session_id = answer.session_id
              and visit.payload->>'expectedRevision' in (
                answer.payload->>'expectedRevision', answer.resulting_revision::text
              )
              and visit.operation = 'resume'
            where answer.session_id = s.id and answer.operation = 'answer'
              and answer.payload->>'itemId' = i.id::text
          )) end as accessed_at,
        case when s.target_kind = 'playlist' then coalesce(a.answered_at, s.updated_at)
          else s.created_at end as attempt_at
      from sessions s
      join public.training_session_items i on i.session_id = s.id
      join public.scenario_versions v on v.id = i.scenario_version_id
      left join public.attempts a on a.item_id = i.id
      where s.user_id = actor and (
        (a.id is not null and (s.target_kind in ('scenario', 'playlist') or s.phase = 'ended'))
        or (s.target_kind in ('scenario', 'playlist') and s.phase = 'setup'
            and i.position = s.current_index and not s.waiting_for_scenario)
      )
    ), latest as (
      select distinct on (scenario_id) * from eligible
      order by scenario_id, attempt_at desc, id desc
    )
    select jsonb_build_object(
      'hasSessions', exists(select from public.training_sessions where user_id = actor),
      'runs', (select coalesce(jsonb_agg(
        private.session_summary(id) || jsonb_build_object('accessedAt', last_access)
        order by last_access desc, id
      ), '[]'::jsonb) from latest_runs),
      'scenarios', coalesce(jsonb_agg(jsonb_build_object(
        'scenarioId', scenario_id, 'sessionId', latest.id, 'title', challenge->>'title',
        'topic', challenge->>'topic', 'context', challenge->>'context',
        'players', concat_ws(' · ', challenge#>>'{source,player}', challenge#>>'{source,agent}', challenge#>>'{source,map}'),
        'accessedAt', accessed_at, 'completed', completed,
        'replayAvailable', private.scenario_publicly_available(scenario_id),
        'active', case when owner.id is not null then jsonb_build_object('id', owner.id, 'revision', owner.revision) end
      ) order by accessed_at desc, scenario_id), '[]'::jsonb)
    ) from latest
    left join public.training_sessions owner on owner.id = private.active_scenario_session(actor, latest.scenario_id)
  );
end $$;
commit;
