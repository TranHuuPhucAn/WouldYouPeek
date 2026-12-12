begin;

create function public.get_scenario_history() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := private.require_verified_user();
begin
  return (
    with latest as (
      select distinct on (v.scenario_id)
        v.scenario_id, v.challenge, s.id,
        a.id is not null as completed,
        greatest(s.updated_at, (
          select max(c.created_at) from private.session_commands c
          where c.session_id = s.id and c.user_id = actor
        )) as accessed_at
      from public.training_sessions s
      join public.training_session_items i on i.session_id = s.id
      join public.scenario_versions v on v.id = i.scenario_version_id
      left join public.attempts a on a.item_id = i.id
      where s.user_id = actor and (
        (s.target_kind = 'scenario' and (s.phase = 'setup' or a.id is not null))
        or (s.phase = 'ended' and a.id is not null)
      )
      order by v.scenario_id, s.created_at desc, s.id desc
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
grant create on schema public to wyp_rpc;
alter function public.get_scenario_history() owner to wyp_rpc;
revoke create on schema public from wyp_rpc;
revoke all on function public.get_scenario_history() from public, anon;
grant execute on function public.get_scenario_history() to authenticated;
commit;
