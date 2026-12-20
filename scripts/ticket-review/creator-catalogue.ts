import { randomUUID } from "node:crypto";
import type { CreatorScenarioSnapshot } from "../../src/contracts/creator";
import type { CreatorPlaylistSnapshot, PlaylistMutationResponse } from "../../src/contracts/playlist";
import {
  createDraftFixture,
  publishScenarioFixture,
  reviewDraftFixture,
  rpc,
  saveDraftFixture,
  validContent,
} from "../../tests/integration/helpers/creator-scenarios";
import {
  createPlaylist, publishPlaylist, savePlaylist, saveProfile, selected, withdrawScenario,
} from "../../tests/integration/helpers/playlists";
import type { TestUser } from "../../tests/integration/helpers/test-users";

function example({ id, draft, revision }: CreatorScenarioSnapshot) {
  return { id, title: draft.content.title, revision };
}

function playlistExample({ id, draft, revision }: CreatorPlaylistSnapshot) {
  return {
    id, title: draft.content.title, revision, draftRevision: draft.revision,
    itemCount: draft.content.items.length,
  };
}

async function playlistCatalogue(
  creator: TestUser, other: TestUser,
  live: CreatorScenarioSnapshot, retiring: CreatorScenarioSnapshot,
) {
  const query = "Coast";
  const profile = await saveProfile(creator, "Coast Coach");
  const items = [selected(live)];
  const later = await createPlaylist(creator, items, query + " — Beacon rotation");
  const overlap = await createPlaylist(other, [], later.draft.content.title);
  const drills = 19;
  for (let i = 1; i <= drills; i++)
    await createPlaylist(creator, items, query + " — Practice " + i);
  const long = await createPlaylist(creator, items, query +
    " — Covering the last approach to the site while your teammate rotates and the defenders regroup behind the boxes");

  const suffix = " " + creator.id.slice(0, 8);
  const published = await publishPlaylist(creator, items, query + " — Opening round" + suffix);
  const incomplete = await savePlaylist(creator, published, {
    ...published.draft.content, title: published.draft.content.title + " revised", items: [],
  });
  const blocked = await publishPlaylist(creator, [selected(retiring)], query + " — Late flank" + suffix);
  const retired = await publishPlaylist(creator, items, query + " — Old tactics" + suffix);
  const { playlist: withdrawn } = await rpc<PlaylistMutationResponse>(
    creator.client, "unpublish_creator_playlist", {
      p_playlist_id: retired.id, p_request_id: randomUUID(), p_expected_revision: retired.revision,
    },
  );
  const unpublished = drills + [later, long].length;
  const publishedCount = [published, blocked].length;
  return {
    query, noMatch: "Glacier",
    counts: { all: unpublished + publishedCount + 1, unpublished, published: publishedCount, withdrawn: 1 },
    later: playlistExample(later), other: playlistExample(overlap), long: playlistExample(long),
    incomplete: playlistExample(incomplete), blocked: playlistExample(blocked), withdrawn: playlistExample(withdrawn),
    live: {
      id: published.id, title: published.draft.content.title, publicationVersion: published.publication.currentVersion,
      credit: { kind: "creator", displayName: profile.displayName }, itemCount: items.length, items,
    },
    blockedSelection: selected(retiring),
  };
}

export async function creatorCatalogue(creator: TestUser, other: TestUser) {
  const query = "Harbor";
  const content = (label: string) => ({ ...validContent(), title: query + " — " + label });
  // Retained publications remain identifiable in the public Library after reset.
  const publish = (label: string) =>
    publishScenarioFixture(creator, content(label + " " + creator.id.slice(0, 8)));

  // Studio lists newest first, including when filtered down to private drafts.
  const later = await createDraftFixture(creator, content("Lantern retake"));
  const overlap = await createDraftFixture(other, later.draft.content);
  const practiceCount = 17;
  for (let i = 1; i <= practiceCount; i++)
    await createDraftFixture(creator, content("Crossfire drill " + i));

  const ready = await createDraftFixture(creator, content(
    "Holding the long angle while your teammate crosses the site to recover the spike before the final rotation",
  ));
  const reviewed = await reviewDraftFixture(creator, await createDraftFixture(creator, content("Last defender")));
  const incomplete = await createDraftFixture(creator, { ...content("Missing decision"), question: "" });
  const live = await publish("Opening duel");
  const revise = async (label: string, complete: boolean) => {
    const original = await publish(label);
    const draft = await saveDraftFixture(creator, original, {
      ...original.draft.content,
      title: original.draft.content.title + " revised",
      question: complete ? original.draft.content.question : "",
    });
    return {
      ...example(draft),
      publicTitle: original.draft.content.title,
      publicVersion: original.publication.currentVersion,
    };
  };
  const incompleteRevision = await revise("First contact", false);
  const readyRevision = await revise("Slow push", true);
  const retiring = await publish("Late flank");
  const playlists = await playlistCatalogue(creator, other, live, retiring);
  const withdrawn = await withdrawScenario(creator, retiring);

  const unpublished = practiceCount + [later, ready, reviewed, incomplete].length;
  const published = [live, incompleteRevision, readyRevision].length;
  const scenarios = {
    query, noMatch: "Glacier",
    counts: { all: unpublished + published + 1, unpublished, published, withdrawn: 1 },
    later: example(later), other: example(overlap),
    ready: example(ready), reviewed: example(reviewed), incomplete: example(incomplete),
    live: example(live), incompleteRevision, readyRevision, withdrawn: example(withdrawn),
  };
  return { scenarios, playlists };
}
