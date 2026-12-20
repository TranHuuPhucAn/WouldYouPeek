begin;
grant create on schema public, private to wyp_rpc;

-- One row per published Playlist. The membership predicate keeps mixed
-- Playlists intact and does not multiply them by the number of matches.
create function private.library_playlists(
  p_player_id uuid, p_progress text, p_untouched boolean, q text
) returns table(id uuid, first_published_at timestamptz, status text)
language sql stable security invoker set search_path='' as $$
  with latest as (
    -- Only explicit completion counts. Skip ended runs for History, but
    -- include them in the started set when checking for Untouched items.
    select distinct on (target_playlist_id) target_playlist_id,
      case when phase='completed' then 'completed' else 'in-progress' end as status
    from public.training_sessions
    where user_id=(select private.current_user_id()) and target_playlist_id is not null
      and (p_untouched or p_progress='unplayed'
        or (p_progress is not null and phase<>'ended'))
    order by target_playlist_id,created_at desc,id desc
  )
  select p.id,p.first_published_at,l.status
  from public.playlists p left join latest l on l.target_playlist_id=p.id
  where private.playlist_publication_available(p.current_version)
    and case when p_untouched or p_progress='unplayed' then l.target_playlist_id is null
      when p_progress is null or p_progress='all' then true
      else l.status=p_progress end
    and (p_player_id is null or exists (
      select 1 from private.playlist_version_players m
      where m.publication_id=p.current_version and m.player_id=p_player_id
    ))
    and (q='' or exists (
      select 1 from private.playlist_version_players m
      join private.player_aliases a on a.player_id=m.player_id
      where m.publication_id=p.current_version and strpos(a.normalized_key,q)>0
    ))
$$;

alter function private.library_playlists(uuid,text,boolean,text) owner to wyp_rpc;
revoke all on function private.library_playlists(uuid,text,boolean,text)
  from public, anon, authenticated;

create or replace function public.list_library_playlists(
  p_query text default '', p_player_id uuid default null, p_cursor text default null,
  p_limit integer default 20, p_untouched boolean default false, p_progress text default null
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  q text := private.playlist_query(p_query);
  prefix text := private.library_prefix(p_progress,p_untouched,'playlists');
  filter jsonb := jsonb_build_object('query',q,'playerId',p_player_id);
  cur jsonb;
begin
  if p_limit is null or p_limit not between 1 and 50 then
    raise exception using errcode='P0001',message='INVALID_REQUEST';
  end if;
  cur:=private.playlist_cursor(private.library_cursor_body(p_cursor,prefix),'library-playlists',filter);
  return (
    with page as (
      select *,row_number() over(order by first_published_at desc,id desc) n
      from private.library_playlists(p_player_id,p_progress,p_untouched,q)
      where cur is null or (first_published_at,id)<((cur->>'at')::timestamptz,(cur->>'id')::uuid)
      order by first_published_at desc,id desc limit p_limit+1
    )
    select jsonb_build_object(
      'playlists',coalesce(jsonb_agg(private.playlist_public_preview(id) ||
        case when status is null then '{}'::jsonb else jsonb_build_object('progress',status) end
        order by n) filter(where n<=p_limit),'[]'),
      'nextCursor',case when count(*)>p_limit then prefix || private.encode_creator_cursor(
        jsonb_build_object('v',1,'kind','library-playlists','filter',filter,
          'at',max(first_published_at) filter(where n=p_limit),'id',max(id::text) filter(where n=p_limit))
      ) end
    ) from page
  );
end $$;

create function public.get_library_player_counts(
  p_player_id uuid, p_progress text default null
) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  -- Apply the same verified account and filter checks as both list RPCs.
  perform private.library_prefix(p_progress,false,'player-counts');
  if public.get_library_player(p_player_id) is null then return null; end if;
  return jsonb_build_object(
    'scenarioCount', (select count(*) from private.library_scenarios(p_progress,false)
                      where player_id=p_player_id),
    'playlistCount', (select count(*) from private.library_playlists(p_player_id,p_progress,false,''))
  );
end $$;

alter function public.get_library_player_counts(uuid,text) owner to wyp_rpc;
revoke all on function public.get_library_player_counts(uuid,text) from public;
grant execute on function public.get_library_player_counts(uuid,text) to anon, authenticated;
revoke create on schema public, private from wyp_rpc;
commit;
