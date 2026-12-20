import type { CreatorScenarioSnapshot } from "@/contracts/creator";
import type { CreatorPlaylistSnapshot, PlaylistSelection } from "@/contracts/playlist";
import { createDraftFixture, rpc, saveDraftFixture, validContent } from "../../tests/integration/helpers/creator-scenarios";
import { createPlaylist, republishScenario, selected } from "../../tests/integration/helpers/playlists";
import type { TestUser } from "../../tests/integration/helpers/test-users";

function describePlaylist({ id, revision, draft }: CreatorPlaylistSnapshot) {
  return { id, path: `/creator/playlists/${id}`, revision, ...draft.content };
}

export async function draftConflicts(
  creator: TestUser,
  first: PlaylistSelection,
  second: PlaylistSelection,
  previous: PlaylistSelection,
) {
  const incomplete = await createPlaylist(creator, [second, first], "");
  const scenario = await createDraftFixture(creator, { ...validContent(), title: "Compass" });
  const sequence = await createPlaylist(creator, [previous, first], "Crossfire pair");
  // Pin the old version before updating one candidate, keeping the picker at 21.
  const source = await rpc<CreatorScenarioSnapshot>(creator.client, "get_creator_scenario", {
    p_scenario_id: previous.scenarioId,
  });
  const changed = await saveDraftFixture(creator, source, {
    ...source.draft.content, topic: "Crossfire timing",
  });
  return {
    incomplete: describePlaylist(incomplete),
    scenario: {
      id: scenario.id, path: `/creator/scenarios/${scenario.id}`,
      revision: scenario.revision, title: scenario.draft.content.title,
    },
    sequence: describePlaylist(sequence),
    newer: selected(await republishScenario(creator, changed)),
  };
}
