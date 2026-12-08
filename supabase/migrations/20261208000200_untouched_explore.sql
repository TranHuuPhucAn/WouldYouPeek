begin;
grant create on schema public, private to wyp_rpc;

-- Starting reaches position zero. Each successful advance reaches one more item.
-- The command log survives ending a run, which clears its current_index.
create function private.reached_scenarios() returns table (scenario_id text)
language sql stable security invoker set search_path = '' as $$
  with advances as (
    select session_id, count(*) as last_position
    from private.session_commands
    where user_id = (select private.current_user_id()) and operation = 'advance'
    group by session_id
  )
  select distinct v.scenario_id
  from public.training_session_items i
  join public.scenario_versions v on v.id = i.scenario_version_id
  left join advances a on a.session_id = i.session_id
  where i.user_id = (select private.current_user_id())
    and i.position <= coalesce(a.last_position, 0)
$$;
alter function private.reached_scenarios() owner to wyp_rpc;
revoke all on function private.reached_scenarios() from public, anon, authenticated;

-- Public cursors retain their existing wire format.
create function private.explore_cursor(p_cursor text, p_untouched boolean) returns text
language plpgsql immutable strict set search_path = '' as $$
begin
  if starts_with(p_cursor, 'untouched_') <> p_untouched then
    raise exception using errcode = 'P0001', message = 'INVALID_REQUEST';
  end if;
  return case when p_untouched then substr(p_cursor, 11) else p_cursor end;
end $$;
alter function private.explore_cursor(text,boolean) owner to wyp_rpc;
revoke all on function private.explore_cursor(text,boolean) from public, anon, authenticated;

drop function public.list_library_previews(text,integer,uuid);
create function public.list_library_previews(p_cursor text default null,p_limit integer default 20,p_player_id uuid default null,p_untouched boolean default false) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare cur jsonb; cursor_at timestamptz; cursor_id text; rows jsonb; more boolean; next_at timestamptz; next_id text;
begin
  if p_limit is null or p_limit<1 or p_limit>50 then raise exception using errcode='P0001',message='INVALID_REQUEST'; end if;
  cur:=private.catalogue_cursor(private.explore_cursor(p_cursor,p_untouched),'scenarios',p_player_id::text);
  cursor_at:=coalesce(cur->>'at',cur->>'publishedAt')::timestamptz; cursor_id:=cur->>'id';
  with page as (
    select s.id,coalesce(s.first_published_at,s.created_at) ordered_at,
      row_number() over(order by coalesce(s.first_published_at,s.created_at) desc,s.id desc) n
    from public.scenarios s join private.scenario_version_players m on m.scenario_version_id=s.current_version
    join private.scenario_answer_keys k on k.scenario_version_id=s.current_version
    where (not p_untouched or s.id not in (select scenario_id from private.reached_scenarios()))
      and private.scenario_publicly_available(s.id) and (p_player_id is null or m.player_id=p_player_id)
      and (p_cursor is null or (coalesce(s.first_published_at,s.created_at),s.id)<(cursor_at,cursor_id))
    order by coalesce(s.first_published_at,s.created_at) desc,s.id desc limit p_limit+1
  ) select coalesce(jsonb_agg(private.library_preview(id) order by n) filter(where n<=p_limit),'[]'),count(*)>p_limit,
      max(ordered_at) filter(where n=p_limit),max(id) filter(where n=p_limit) into rows,more,next_at,next_id from page;
  return jsonb_build_object('scenarios',rows,'nextCursor',case when more then (case when p_untouched then 'untouched_' else '' end) || private.encode_creator_cursor(jsonb_build_object('v',1,'kind','scenarios','playerId',p_player_id,'at',next_at,'id',next_id)) else null end);
end $$;
alter function public.list_library_previews(text,integer,uuid,boolean) owner to wyp_rpc;
revoke all on function public.list_library_previews(text,integer,uuid,boolean) from public;
grant execute on function public.list_library_previews(text,integer,uuid,boolean) to anon, authenticated;

drop function public.list_library_players(text,text,integer);
create function public.list_library_players(p_query text default '',p_cursor text default null,p_limit integer default 12,p_untouched boolean default false) returns jsonb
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
  ) select coalesce(jsonb_agg(jsonb_build_object('player',jsonb_build_object('id',p.id,'displayName',p.display_name),'scenarioCount',p.scenario_count,
      'scenarios',(select jsonb_agg(private.library_preview(x.id) order by x.ordered_at desc,x.id desc)
        from (select v.id,v.ordered_at from visible v where v.player_id=p.id order by v.ordered_at desc,v.id desc limit 3) x)) order by n) filter(where n<=p_limit),'[]'),
      count(*)>p_limit,max(id::text) filter(where n=p_limit)
    into rows,more,next_id from page p;
  return jsonb_build_object('players',rows,'nextCursor',case when more then (case when p_untouched then 'untouched_' else '' end) || private.encode_creator_cursor(jsonb_build_object('v',1,'kind','players','query',query,'id',next_id)) else null end);
end $$;
alter function public.list_library_players(text,text,integer,boolean) owner to wyp_rpc;
revoke all on function public.list_library_players(text,text,integer,boolean) from public;
grant execute on function public.list_library_players(text,text,integer,boolean) to anon, authenticated;

drop function public.list_library_playlists(text,uuid,text,integer);
create function public.list_library_playlists(p_query text default '',p_player_id uuid default null,p_cursor text default null,p_limit integer default 20,p_untouched boolean default false) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare q text:=private.playlist_query(p_query);filter jsonb;cur jsonb;rows jsonb;more boolean;next_at timestamptz;next_id uuid;begin
 if p_limit is null or p_limit<1 or p_limit>50 then raise exception using errcode='P0001',message='INVALID_REQUEST';end if;
 filter:=jsonb_build_object('query',q,'playerId',p_player_id);cur:=private.playlist_cursor(private.explore_cursor(p_cursor,p_untouched),'library-playlists',filter);
 with page as (
 select p.*,row_number() over(order by p.first_published_at desc,p.id desc) n from public.playlists p
 where (not p_untouched or p.id not in (
   select target_playlist_id from public.training_sessions
   where user_id = (select private.current_user_id()) and target_playlist_id is not null
 ))
 and private.playlist_publication_available(p.current_version)
 and (p_player_id is null or exists(select 1 from private.playlist_version_players m where m.publication_id=p.current_version and m.player_id=p_player_id))
 and (q='' or exists(select 1 from private.playlist_version_players m join private.player_aliases a on a.player_id=m.player_id where m.publication_id=p.current_version and strpos(a.normalized_key,q)>0))
 and (cur is null or (p.first_published_at,p.id)<((cur->>'at')::timestamptz,(cur->>'id')::uuid)) order by p.first_published_at desc,p.id desc limit p_limit+1)
 select coalesce(jsonb_agg(private.playlist_public_preview(id) order by n) filter(where n<=p_limit),'[]'::jsonb),count(*)>p_limit,max(first_published_at) filter(where n=p_limit),(max(id::text) filter(where n=p_limit))::uuid into rows,more,next_at,next_id from page;
 return jsonb_build_object('playlists',rows,'nextCursor',case when more then (case when p_untouched then 'untouched_' else '' end) || private.encode_creator_cursor(jsonb_build_object('v',1,'kind','library-playlists','filter',filter,'at',next_at,'id',next_id)) else null end);
end $$;
alter function public.list_library_playlists(text,uuid,text,integer,boolean) owner to wyp_rpc;
revoke all on function public.list_library_playlists(text,uuid,text,integer,boolean) from public;
grant execute on function public.list_library_playlists(text,uuid,text,integer,boolean) to anon, authenticated;

revoke create on schema public, private from wyp_rpc;
commit;
