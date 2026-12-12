begin;

create or replace function public.get_scenario_history() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := private.require_verified_user();
begin
  return (
    with eligible as (
      select
        v.scenario_id, v.challenge, s.id,
        a.id is not null as completed,
        case when s.target_kind = 'playlist' and a.id is not null then a.answered_at
          else greatest(s.updated_at, (
            select max(c.created_at) from private.session_commands c
            where c.session_id = s.id and c.user_id = actor
          )) end as accessed_at,
        case when s.target_kind = 'playlist' then coalesce(a.answered_at, s.updated_at)
          else s.created_at end as attempt_at
      from public.training_sessions s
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
      'runs', (select coalesce(jsonb_agg(private.session_summary(s.id) order by s.updated_at desc, s.id), '[]'::jsonb)
        from public.training_sessions s where s.user_id = actor and s.target_kind <> 'scenario' and s.phase <> 'ended'),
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
