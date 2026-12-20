begin;

-- Keep the original arguments in position for callers without a title query.
drop function public.list_creator_playlists(text,text,integer);
create function public.list_creator_playlists(
  p_status text default 'all', p_cursor text default null,
  p_limit integer default 20, p_query text default ''
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  actor uuid := private.require_creator();
  q text := private.creator_trim(p_query);
  scope jsonb;
  cur jsonb;
  rows jsonb;
  more boolean;
  next_at timestamptz;
  next_id uuid;
begin
  if p_status is null or p_status not in ('all','unpublished','published','withdrawn')
    or p_limit is null or p_limit not between 1 and 50
    or q is null or length(q)>120 or q ~ '[[:cntrl:]]' then
    raise exception using errcode='P0001', message='INVALID_REQUEST';
  end if;
  scope := jsonb_build_object('owner',actor,'status',p_status,'query',q);
  cur := private.playlist_cursor(p_cursor,'creator-playlists',scope);

  -- Review and publication can change updated_at without a draft save.
  with page as (
    select p.id, p.created_at, d.saved_at,
      row_number() over(order by p.created_at desc,p.id desc) n
    from public.playlists p join private.playlist_drafts d on d.playlist_id=p.id
    where p.creator_id=actor and p.kind='creator'
      and (q='' or strpos(lower(d.content->>'title'),lower(q))>0)
      and (p_status='all'
        or p_status='unpublished' and p.current_version is null
        or p_status='published' and p.is_published
        or p_status='withdrawn' and p.current_version is not null and not p.is_published)
      and (cur is null or (p.created_at,p.id)<((cur->>'at')::timestamptz,(cur->>'id')::uuid))
    order by p.created_at desc,p.id desc limit p_limit+1
  )
  select coalesce(jsonb_agg(private.creator_playlist_summary(id) || jsonb_build_object('savedAt',saved_at)
           order by n) filter(where n<=p_limit),'[]'),
         count(*)>p_limit, max(created_at) filter(where n=p_limit), (max(id::text) filter(where n=p_limit))::uuid
    into rows, more, next_at, next_id from page;

  return jsonb_build_object('playlists',rows,'nextCursor',case when more then
    private.encode_creator_cursor(jsonb_build_object(
      'v',1,'kind','creator-playlists','filter',scope,'at',next_at,'id',next_id))
    else null end);
end $$;

grant create on schema public to wyp_creator_rpc;
alter function public.list_creator_playlists(text,text,integer,text) owner to wyp_creator_rpc;
revoke create on schema public from wyp_creator_rpc;
revoke all on function public.list_creator_playlists(text,text,integer,text) from public,anon,authenticated;
grant execute on function public.list_creator_playlists(text,text,integer,text) to authenticated;
commit;
