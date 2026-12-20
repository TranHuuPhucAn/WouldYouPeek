import { publishScenarioFixture, validContent } from "../../tests/integration/helpers/creator-scenarios";
import { createPlaylist, saveProfile, selected } from "../../tests/integration/helpers/playlists";
import type { TestUser } from "../../tests/integration/helpers/test-users";
import { draftConflicts } from "./draft-conflicts";

export async function playlistEditor(creator: TestUser) {
  await saveProfile(creator, "Crossfire Coach");
  const publish = async (position: number) => {
    const label = String(position).padStart(2, "0");
    const content = validContent();
    content.title = "Crossfire " + label;
    // Distinguish retained publications in the Library across applications.
    content.source.player = "Scout" + label + " " + creator.id.slice(0, 8);
    const scenario = await publishScenarioFixture(creator, content);
    return { title: content.title, player: content.source.player, selection: selected(scenario) };
  };
  // The picker sorts by first publication, newest first.
  const later = await publish(20);
  const original = [];
  for (let position = 1; position <= 19; position++) original.push(await publish(position));
  const remaining = await publish(21);
  const conflicts = await draftConflicts(
    creator, original[0].selection, original[1].selection, remaining.selection,
  );
  remaining.selection = conflicts.newer;
  const draft = await createPlaylist(creator, original.map(item => item.selection), "Crossfire practice");
  return {
    id: draft.id,
    revision: draft.revision,
    title: draft.draft.content.title,
    selected: original,
    additions: [later, remaining],
    conflicts,
  };
}
