begin;
grant create on schema public to wyp_rpc;

-- Home and player suggestions retain the compact response by default.
drop function public.list_library_players(text,text,integer,boolean);
create function public.list_library_players(p_query text default '',p_cursor text default null,p_limit integer default 12,p_untouched boolean default false,p_rows boolean default false) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare query text; cur jsonb; rows jsonb; more boolean; cursor_key text; next_id text;
begin
  if p_limit is null or p_limit<1 or p_limit>50 or p_query is null or length(p_query)>800 then raise exception using errcode='P0001',message='INVALID_REQUEST'; end if;
  query:=case when regexp_replace(normalize(p_query,NFKC),U&'[\0009-\000D\0020\0085\00A0\1680\2000-\200A\2028\2029\202F\205F\3000]+','','g')='' then '' else private.normalize_player_key(p_query) end;
  if length(query)>100 then raise exception using errcode='P0001',message='INVALID_REQUEST'; end if;
  cur:=private.catalogue_cursor(private.explore_cursor(p_cursor,p_untouched),'players',query);
  if cur is not null then
    select normalized_key into cursor_key from public.players where id=(cur->>'id')::uuid;
    if not found then raise exception using errcode='P0001',message='INVALID_REQUEST'; end if;
  end if;
  with visible as (
    select s.id,s.current_version,coalesce(s.first_published_at,s.created_at) ordered_at,m.player_id
    from public.scenarios s join private.scenario_version_players m on m.scenario_version_id=s.current_version
    join private.scenario_answer_keys k on k.scenario_version_id=s.current_version
    where (not p_untouched or s.id not in (select scenario_id from private.reached_scenarios()))
      and private.scenario_publicly_available(s.id)
  ), page as (
    select p.*,row_number() over(order by p.normalized_key collate "C",p.id) n,
      (select count(*) from visible v where v.player_id=p.id) scenario_count
    from public.players p
    where exists(select 1 from visible v where v.player_id=p.id)
      and (query='' or position(query in p.normalized_key)>0 or exists(select 1 from private.player_aliases a where a.player_id=p.id and position(query in a.normalized_key)>0))
      and (p_cursor is null or (p.normalized_key collate "C",p.id)>(cursor_key collate "C",(cur->>'id')::uuid))
    order by p.normalized_key collate "C",p.id limit p_limit+1
  )
  select coalesce(jsonb_agg(
      jsonb_build_object(
        'player',jsonb_build_object('id',p.id,'displayName',p.display_name),
        'scenarioCount',p.scenario_count
      ) || case when p_rows then
        -- Use the same ordering, visibility and player-bound cursor as later pages.
        public.list_library_previews(null, 6, p.id, p_untouched)
      else
        jsonb_build_object('scenarios', (
          select jsonb_agg(private.library_preview(x.id) order by x.ordered_at desc,x.id desc)
          from (
            select v.id,v.ordered_at from visible v where v.player_id=p.id
            order by v.ordered_at desc,v.id desc limit 3
          ) x
        ))
      end order by n) filter(where n<=p_limit),'[]'),
    count(*)>p_limit,max(id::text) filter(where n=p_limit)
    into rows,more,next_id from page p;
  return jsonb_build_object('players',rows,'nextCursor',case when more then (case when p_untouched then 'untouched_' else '' end) || private.encode_creator_cursor(jsonb_build_object('v',1,'kind','players','query',query,'id',next_id)) else null end);
end $$;
alter function public.list_library_players(text,text,integer,boolean,boolean) owner to wyp_rpc;
revoke all on function public.list_library_players(text,text,integer,boolean,boolean) from public;
grant execute on function public.list_library_players(text,text,integer,boolean,boolean) to anon, authenticated;

revoke create on schema public from wyp_rpc;
commit;
