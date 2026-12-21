begin;
grant create on schema public, private to wyp_rpc;

-- Null progress preserves the public Home, picker and legacy Explore contracts.
-- Private cursors include a scope fingerprint, never a raw account id. This
-- guards page boundaries only. All access is checked again on every request.
create function private.library_prefix(
  progress text, untouched boolean, scope text
) returns text language plpgsql stable security invoker set search_path='' as $$
begin
  if progress is null then
    return case when untouched then 'untouched_' else '' end;
  end if;
  if untouched or progress not in ('all','unplayed','in-progress','completed') then
    raise exception using errcode='P0001', message='INVALID_REQUEST';
  end if;
  return progress || '_' || md5(private.require_verified_user()::text || scope) || '_';
end $$;

create function private.library_cursor_body(token text, prefix text)
returns text language plpgsql immutable strict set search_path='' as $$
begin
  if not starts_with(token, prefix) then
    raise exception using errcode='P0001', message='INVALID_REQUEST';
  end if;
  return substr(token, length(prefix)+1);
end $$;

-- A saved choice counts immediately. Match the eligibility and attempt order
-- in get_scenario_history, including an earlier answer after an abandoned run.
create function private.library_scenarios(progress text, untouched boolean)
returns table(id text, player_id uuid, ordered_at timestamptz, badge jsonb)
language sql stable security invoker set search_path='' as $$
  with latest as (
    select distinct on (v.scenario_id) v.scenario_id,
      case when a.id is null then 'in-progress' else 'completed' end as status
    from public.training_sessions r
    join public.training_session_items i on i.session_id=r.id
    join public.scenario_versions v on v.id=i.scenario_version_id
    left join public.attempts a on a.item_id=i.id
    where progress in ('all','completed','in-progress')
      and r.user_id=(select private.current_user_id()) and (
        (a.id is not null and (r.target_kind in ('scenario','playlist') or r.phase='ended'))
        or (r.target_kind in ('scenario','playlist') and r.phase='setup'
            and i.position=r.current_index and not r.waiting_for_scenario)
      )
    order by v.scenario_id,
      case when r.target_kind='playlist' then coalesce(a.answered_at,r.updated_at)
        else r.created_at end desc, r.id desc
  )
  select s.id, m.player_id, coalesce(s.first_published_at,s.created_at),
    case when l.status is null then '{}'::jsonb else jsonb_build_object('progress',l.status) end
  from public.scenarios s
  join private.scenario_version_players m on m.scenario_version_id=s.current_version
  join private.scenario_answer_keys k on k.scenario_version_id=s.current_version
  left join latest l on l.scenario_id=s.id
  where private.scenario_publicly_available(s.id)
    and case
      when untouched or progress='unplayed' then
        s.id not in (select scenario_id from private.reached_scenarios())
      when progress is null or progress='all' then true
      else l.status=progress
    end
$$;

drop function public.list_library_previews(text,integer,uuid,boolean);
create function public.list_library_previews(
  p_cursor text default null, p_limit integer default 20, p_player_id uuid default null,
  p_untouched boolean default false, p_progress text default null, p_query text default ''
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  prefix text := private.library_prefix(p_progress,p_untouched,'scenarios:' || private.playlist_query(p_query));
  cur jsonb;
  cursor_at timestamptz;
begin
  if p_limit is null or p_limit not between 1 and 50 then
    raise exception using errcode='P0001',message='INVALID_REQUEST';
  end if;
  cur:=private.catalogue_cursor(private.library_cursor_body(p_cursor,prefix),'scenarios',p_player_id::text);
  cursor_at:=coalesce(cur->>'at',cur->>'publishedAt')::timestamptz;
  return (
    with page as (
      select *,row_number() over(order by ordered_at desc,id desc) n
      from private.library_scenarios(p_progress,p_untouched)
      where (p_player_id is null or player_id=p_player_id)
        and (cur is null or (ordered_at,id)<(cursor_at,cur->>'id'))
      order by ordered_at desc,id desc limit p_limit+1
    )
    select jsonb_build_object(
      'scenarios',coalesce(jsonb_agg(private.library_preview(id) || badge order by n)
        filter(where n<=p_limit),'[]'),
      'nextCursor',case when count(*)>p_limit then prefix || private.encode_creator_cursor(
        jsonb_build_object('v',1,'kind','scenarios','playerId',p_player_id,
          'at',max(ordered_at) filter(where n=p_limit),'id',max(id) filter(where n=p_limit))
      ) end
    ) from page
  );
end $$;

drop function public.list_library_players(text,text,integer,boolean,boolean);
create function public.list_library_players(
  p_query text default '',p_cursor text default null,p_limit integer default 12,
  p_untouched boolean default false,p_rows boolean default false,p_progress text default null
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  query text := private.playlist_query(p_query);
  prefix text := private.library_prefix(p_progress,p_untouched,case when p_rows then 'rows' else 'players' end);
  row_prefix text := private.library_prefix(p_progress,p_untouched,'scenarios:' || query);
  cur jsonb;
  cursor_key text;
begin
  if p_limit is null or p_limit not between 1 and 50 then
    raise exception using errcode='P0001',message='INVALID_REQUEST';
  end if;
  cur:=private.catalogue_cursor(private.library_cursor_body(p_cursor,prefix),'players',query);
  if cur is not null then
    select normalized_key into cursor_key from public.players where id=(cur->>'id')::uuid;
    if not found then raise exception using errcode='P0001',message='INVALID_REQUEST'; end if;
  end if;
  return (
    with visible as materialized (
      select *,row_number() over(partition by player_id order by ordered_at desc,id desc) pos
      from private.library_scenarios(p_progress,p_untouched)
    ), page as (
      select p.id,p.display_name,count(*) scenario_count,
        row_number() over(order by p.normalized_key collate "C",p.id) n
      from public.players p join visible v on v.player_id=p.id
      where (query='' or position(query in p.normalized_key)>0 or exists (
        select 1 from private.player_aliases a where a.player_id=p.id and position(query in a.normalized_key)>0
      ))
      and (cur is null or (p.normalized_key collate "C",p.id)>(cursor_key collate "C",(cur->>'id')::uuid))
      group by p.id
      order by p.normalized_key collate "C",p.id limit p_limit+1
    )
    select jsonb_build_object(
      'players',coalesce(jsonb_agg(jsonb_build_object(
        'player',jsonb_build_object('id',p.id,'displayName',p.display_name),
        'scenarioCount',p.scenario_count,
        'scenarios',(select jsonb_agg(private.library_preview(v.id) || v.badge order by v.pos)
          from visible v where v.player_id=p.id and v.pos<=case when p_rows then 6 else 3 end)
      ) || case when p_rows then jsonb_build_object('nextCursor',(
        select row_prefix || private.encode_creator_cursor(jsonb_build_object(
          'v',1,'kind','scenarios','playerId',p.id,'at',v.ordered_at,'id',v.id
        )) from visible v where v.player_id=p.id and v.pos=6 and p.scenario_count>6
      )) else '{}'::jsonb end order by n) filter(where n<=p_limit),'[]'),
      'nextCursor',case when count(*)>p_limit then prefix || private.encode_creator_cursor(
        jsonb_build_object('v',1,'kind','players','query',query,'id',max(id::text) filter(where n=p_limit))
      ) end
    ) from page p
  );
end $$;

alter function private.library_prefix(text,boolean,text) owner to wyp_rpc;
alter function private.library_cursor_body(text,text) owner to wyp_rpc;
alter function private.library_scenarios(text,boolean) owner to wyp_rpc;
revoke all on function private.library_prefix(text,boolean,text),
  private.library_cursor_body(text,text),private.library_scenarios(text,boolean)
  from public, anon, authenticated;
alter function public.list_library_previews(text,integer,uuid,boolean,text,text) owner to wyp_rpc;
alter function public.list_library_players(text,text,integer,boolean,boolean,text) owner to wyp_rpc;
revoke all on function public.list_library_previews(text,integer,uuid,boolean,text,text),
  public.list_library_players(text,text,integer,boolean,boolean,text) from public;
grant execute on function public.list_library_previews(text,integer,uuid,boolean,text,text),
  public.list_library_players(text,text,integer,boolean,boolean,text) to anon, authenticated;
revoke create on schema public, private from wyp_rpc;
commit;
