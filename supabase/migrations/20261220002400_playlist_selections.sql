begin;

-- Newly selected versions must still be offered by the creator's picker.
-- Existing drafts can keep their selections, including unavailable versions,
-- while the creator repairs other fields. Review still checks every selection.
create or replace function public.save_creator_playlist(
  p_playlist_id uuid, p_request_id uuid, p_expected_revision integer, p_content jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := private.require_creator();
  issues jsonb := private.validate_playlist_draft(p_content,false);
  v_content jsonb;
  payload jsonb;
  replay jsonb;
  d private.playlist_drafts;
  item record;
begin
  if p_request_id is null then raise exception using errcode='P0001', message='INVALID_REQUEST'; end if;
  if issues <> '[]'::jsonb then
    raise exception using errcode='P0001', message='INVALID_REQUEST',
      detail=jsonb_build_object('issues',issues)::text;
  end if;
  v_content := private.normalize_playlist_content(p_content);
  payload := jsonb_build_object('playlistId',p_playlist_id,'expectedRevision',p_expected_revision,'content',v_content);
  perform pg_advisory_xact_lock(hashtextextended(actor::text,1));
  replay := private.match_playlist_command(actor,p_request_id,'save',payload);
  if replay is not null then return replay; end if;
  d := private.lock_playlist_draft(p_playlist_id,p_expected_revision);
  perform private.lock_playlist_scenarios(v_content);

  for item in select * from jsonb_array_elements(v_content->'items') with ordinality loop
    if d.content->'items' @> jsonb_build_array(item.value) then continue; end if;
    if not exists (
      select 1 from public.scenarios s join public.scenario_versions v on v.id=s.current_version
      where s.id=item.value->>'scenarioId' and v.content_version=item.value->>'scenarioVersion'
        and s.creator_id=actor and not s.is_demo and private.scenario_publicly_available(s.id)
        and private.playlist_item_preview(v.id) is not null and private.playlist_version_media_ready(v.id)
    ) then
      raise exception using errcode='P0001', message='INVALID_REQUEST',
        detail=jsonb_build_object('issues',private.creator_issue(
          'items.'||(item.ordinality-1), 'INVALID_SELECTION',
          'Selection '||item.ordinality||' is no longer available. Remove it and search again for a published version.'
        ))::text;
    end if;
  end loop;

  update private.playlist_drafts set content=v_content, checksum=md5(v_content::text),
    revision=revision+1, draft_revision=draft_revision+case when v_content is distinct from d.content then 1 else 0 end,
    review_id=case when v_content is distinct from d.content then null else review_id end,
    saved_at=now(), updated_at=now() where playlist_id=p_playlist_id;
  update public.playlists set updated_at=now() where id=p_playlist_id;
  return private.record_playlist_command(actor,p_request_id,'save',payload,p_playlist_id);
end $$;

create or replace function public.list_creator_playlist_scenarios(
  p_query text default '', p_cursor text default null, p_limit integer default 20
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  actor uuid := private.require_creator();
  q text := private.playlist_query(p_query);
  scope jsonb := jsonb_build_object('query',q);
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
