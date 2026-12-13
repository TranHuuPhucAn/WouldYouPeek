-- Keep the request-only command available to existing editors and uploads.
create function public.create_populated_scenario(p_request_id uuid, p_content jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.require_creator();
  new_id text := gen_random_uuid()::text;
  content jsonb;
  issues jsonb;
  replay jsonb;
begin
  if p_request_id is null or p_content is null or p_content->'source'->>'kind' = 'uploaded' then
    raise exception using errcode='P0001', message='INVALID_REQUEST';
  end if;
  issues := private.validate_creator_draft(p_content, true);
  if jsonb_array_length(issues) > 0 then
    raise exception using errcode='P0001', message='INVALID_REQUEST',
      detail=jsonb_build_object('issues', issues)::text;
  end if;
  content := private.normalize_creator_content(p_content);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text, 1));
  replay := private.match_creator_command(actor, p_request_id, 'create', content);
  if replay is not null then return replay; end if;

  insert into public.scenarios(id, title, topic, sort_order, creator_id)
    values(new_id, content->>'title', content->>'topic', 1, actor);
  insert into private.scenario_drafts(scenario_id, revision, draft_revision, content, checksum)
    values(new_id, 1, 1, content, private.creator_content_checksum(content));
  return private.record_creator_command(actor, p_request_id, 'create', content, new_id);
end $$;

grant create on schema public to wyp_creator_rpc;
alter function public.create_populated_scenario(uuid,jsonb) owner to wyp_creator_rpc;
revoke create on schema public from wyp_creator_rpc;
revoke all on function public.create_populated_scenario(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.create_populated_scenario(uuid,jsonb) to authenticated;
