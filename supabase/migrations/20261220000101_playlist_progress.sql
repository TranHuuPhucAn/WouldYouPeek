begin;
grant create on schema public to wyp_rpc;
drop function public.list_library_playlists(text,uuid,text,integer,boolean);
create function public.list_library_playlists(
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
    ), page as (
      select p.id,p.first_published_at,l.status,
        row_number() over(order by p.first_published_at desc,p.id desc) n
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
        and (cur is null or (p.first_published_at,p.id)<((cur->>'at')::timestamptz,(cur->>'id')::uuid))
      order by p.first_published_at desc,p.id desc limit p_limit+1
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
alter function public.list_library_playlists(text,uuid,text,integer,boolean,text) owner to wyp_rpc;
revoke all on function public.list_library_playlists(text,uuid,text,integer,boolean,text) from public;
grant execute on function public.list_library_playlists(text,uuid,text,integer,boolean,text) to anon, authenticated;
revoke create on schema public from wyp_rpc;
commit;
