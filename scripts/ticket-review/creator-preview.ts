import type { CreatorDraftContent } from "../../src/contracts/creator";
import {
  createDraftFixture,
  validContent,
} from "../../tests/integration/helpers/creator-scenarios";
import {
  fixture,
  uploadedContent,
  uploadReady,
} from "../../tests/integration/helpers/videos";
import {
  fixtureSql,
  sqlLiteral,
} from "../../tests/integration/helpers/database";
import { createLocalTestClient } from "../../tests/integration/helpers/local-supabase";
import type { TestUser } from "../../tests/integration/helpers/test-users";

async function savePreview(creator: TestUser, content: CreatorDraftContent) {
  const recording =
    content.source.kind === "uploaded" ? "Upload" : "Simulated YouTube";
  content.title = recording + " — " + content.title;
  content.context = [
    recording + " practice round. " + content.context,
    "From A Short, look first at the edge of the smoke nearest Lamps. A player stepping through that edge would enter your line of sight before you could see the rest of the site. The smoke hides the approach on the far side. It gives you no information about how many defenders might be waiting there.",
    "Next, follow the teammates crossing ahead of you. The first player has room to move toward cover while the second is still near the entrance. Their positions tell you where a trade might be possible. They cannot tell you which angles either player intends to hold after the crossing.",
    "The reload gives you a moment to look at the minimap. Compare the distance between your position and the closest teammate with the distance to the corner. If that teammate stops at the next piece of cover, the spacing will change before your next action finishes.",
    "There are two separate timings to track. One is the time until your rifle is ready. The other is the time a defender would need to move from the smoke to a position where they could see your teammate. Only the first timing is visible from this perspective.",
    "Look back at the route into Lamps. A step forward changes how much of the doorway you can see and how much of your position is exposed to the site. The view through the entrance is narrow enough that a teammate crossing it can briefly block your sightline.",
    "At the pause, check the last visible position of each teammate again. No new contact has resolved the uncertainty behind the smoke. Base your call on the picture available at the end of the reload.",
  ].join("\n\n");
  content.options[0].assessment = "recommended";
  content.options[2].assessment = "risky";
  const saved = await createDraftFixture(creator, content);
  if (!saved.readiness.canReview) throw Error("Incomplete preview draft.");
  return {
    path: `/creator/scenarios/${saved.id}/review`,
    expected: saved.draft.content,
  };
}

export async function creatorPreviews(creator: TestUser) {
  const video = await uploadReady(creator, await fixture());
  return {
    upload: await savePreview(creator, uploadedContent(video.id)),
    youtube: await savePreview(creator, validContent()),
  };
}

// Auth deletion alone detaches drafts and assets. Remove their dependencies
// while the tagged owner still identifies interrupted preparations.
export async function resetPreviews(owner: string) {
  const creators = `select id from auth.users where raw_app_meta_data->>'review_fixture' = ${sqlLiteral(owner)}`;
  const paths = fixtureSql(
    `select object_path from private.video_assets where owner_id in (${creators})`,
  );
  if (paths) {
    const { error } = await createLocalTestClient("admin")
      .storage.from("creator-vods")
      .remove(paths.split("\n"));
    if (error) throw error;
  }
  fixtureSql(`
    begin;
    create temporary table preview_owners on commit drop as ${creators};
    create temporary table preview_scenarios on commit drop as
      select id from public.scenarios where creator_id in (select id from preview_owners);
    delete from private.scenario_draft_assets where scenario_id in (select id from preview_scenarios);
    delete from private.scenario_drafts where scenario_id in (select id from preview_scenarios);
    delete from private.creator_commands where actor_id in (select id from preview_owners);
    delete from public.scenarios where id in (select id from preview_scenarios);
    delete from private.video_asset_commands where actor_id in (select id from preview_owners);
    delete from private.video_assets where owner_id in (select id from preview_owners);
    delete from auth.users where id in (select id from preview_owners);
    commit;
  `);
}
