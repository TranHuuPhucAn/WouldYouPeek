-- Keep the existing draft and publication formats valid for older clients.
alter table private.scenario_drafts drop constraint scenario_drafts_content_check;
alter table private.scenario_drafts add constraint scenario_drafts_content_check
  check (jsonb_typeof(content) = 'object'
    and octet_length((content #- '{media,openingFrame}')::text) <= 65536
    and octet_length(content::text) <= 163872);

alter function private.validate_creator_draft(jsonb, boolean) rename to validate_creator_draft_without_frame;
create function private.validate_creator_draft(p_content jsonb, p_publish boolean default false) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  frame jsonb := p_content #> '{media,openingFrame}';
  issues jsonb := private.validate_creator_draft_without_frame(
    case when frame is null then p_content else p_content #- '{media,openingFrame}' end,
    p_publish
  );
begin
  if frame = 'null'::jsonb and p_publish then
    return issues || private.creator_issue('media.openingFrame', 'REQUIRED', 'Capture the Setup opening frame before review.');
  end if;
  if frame is not null and frame <> 'null'::jsonb and (
    jsonb_typeof(frame) <> 'string'
    or jsonb_typeof(p_content #> '{media,startSeconds}') is distinct from 'number'
    or octet_length(frame #>> '{}') > 98304
    or (frame #>> '{}') !~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]+={0,2}$'
  ) then
    return issues || private.creator_issue('media.openingFrame', 'INVALID_VALUE', 'Use the captured Setup frame.');
  end if;
  return issues;
end $$;

alter function private.project_creator_publication(text, text, jsonb) rename to project_creator_publication_without_frame;
create function private.project_creator_publication(p_scenario_id text, p_content_version text, p_content jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  frame jsonb := p_content #> '{media,openingFrame}';
  result jsonb := private.project_creator_publication_without_frame(p_scenario_id, p_content_version, p_content);
begin
  if jsonb_typeof(frame) = 'string' then
    result := jsonb_set(result, '{challenge,setup,openingFrame}', frame);
  end if;
  return result;
end $$;

grant create on schema private to wyp_creator_rpc;
alter function private.validate_creator_draft(jsonb, boolean) owner to wyp_creator_rpc;
alter function private.project_creator_publication(text, text, jsonb) owner to wyp_creator_rpc;
revoke create on schema private from wyp_creator_rpc;
revoke all on function private.validate_creator_draft(jsonb, boolean),
  private.project_creator_publication(text, text, jsonb) from public, anon, authenticated;
