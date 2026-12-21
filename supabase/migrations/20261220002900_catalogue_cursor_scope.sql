begin;

create or replace function private.library_prefix(
  progress text, untouched boolean, scope text
) returns text language plpgsql stable security invoker set search_path='' as $$
begin
  if progress is null then
    -- Home and the compact picker retain their public continuation format.
    if scope = 'rows' or starts_with(scope, 'scenarios:') then
      return case when untouched then 'untouched_' else '' end || 'scope_' || md5(scope) || '_';
    end if;
    return case when untouched then 'untouched_' else '' end;
  end if;
  if untouched or progress not in ('all','unplayed','in-progress','completed') then
    raise exception using errcode='P0001', message='INVALID_REQUEST';
  end if;
  return progress || '_' || md5(private.require_verified_user()::text || scope) || '_';
end $$;

create or replace function public.list_creator_playlist_scenarios(
  p_query text default '', p_cursor text default null, p_limit integer default 20
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  actor uuid := private.require_creator();
  q text := private.playlist_query(p_query);
  scope jsonb := jsonb_build_object('query',q,'owner',actor);
  cur jsonb;
  rows jsonb;
  more boolean;
  next_at timestamptz;
  next_id text;
begin
  if p_limit is null or p_limit not between 1 and 50 then
    raise exception using errcode='P0001', message='INVALID_REQUEST';
  end if;
  cur := private.playlist_cursor(p_cursor,'playlist-candidates',scope);
  with page as (
    select s.id,s.first_published_at,s.current_version,
      row_number() over(order by s.first_published_at desc,s.id desc) n
    from public.scenarios s join public.scenario_versions v on v.id=s.current_version
    where s.creator_id=actor and not s.is_demo and private.scenario_publicly_available(s.id)
      and private.playlist_item_preview(v.id) is not null and private.playlist_version_media_ready(v.id)
      and (q='' or private.playlist_candidate_matches(v.id,q))
      and (cur is null or (s.first_published_at,s.id)<((cur->>'at')::timestamptz,cur->>'id'))
    order by s.first_published_at desc,s.id desc limit p_limit+1
  )
  select coalesce(jsonb_agg(private.playlist_item_preview(current_version) order by n)
           filter(where n<=p_limit),'[]'::jsonb),
    count(*)>p_limit,max(first_published_at) filter(where n=p_limit),max(id) filter(where n=p_limit)
    into rows,more,next_at,next_id from page;

  return jsonb_build_object('scenarios',rows,'nextCursor',case when more then
    private.encode_creator_cursor(jsonb_build_object(
      'v',1,'kind','playlist-candidates','filter',scope,'at',next_at,'id',next_id))
    else null end);
end $$;
commit;
