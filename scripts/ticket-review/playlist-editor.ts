import { publishScenarioFixture, saveDraftFixture, validContent } from "../../tests/integration/helpers/creator-scenarios";
import {
  createPlaylist, publishPlaylist, publishReviewed, republishScenario, reviewPlaylist,
  savePlaylist, saveProfile, selected, startPlaylist,
} from "../../tests/integration/helpers/playlists";
import { fixture, uploadedContent, uploadReady } from "../../tests/integration/helpers/videos";
import { advance, answer } from "./player";
import type { TestUser } from "../../tests/integration/helpers/test-users";
import { draftConflicts } from "./draft-conflicts";

async function playlistVersions(owner: TestUser, returning: TestUser) {
  const first = await saveProfile(owner, "Anchor Coach");
  const suffix = " " + owner.id.slice(0, 8);
  const video = await uploadReady(owner, await fixture());
  const publish = async (name: string, content = validContent()) => {
    content.title = name + suffix;
    return selected(await publishScenarioFixture(owner, content));
  };
  const anchor = await publish("Anchor", uploadedContent(video.id));
  const flank = await publishScenarioFixture(owner, { ...validContent(), title: "Flank" + suffix });
  const original = selected(flank);
  const rotate = await publish("Rotate");
  const saved = await publishPlaylist(owner, [anchor, original], "Rotations" + suffix);
  const { session } = await startPlaylist(returning, saved);
  await advance(returning, await answer(returning, session));

  const second = await saveProfile(owner, "Flank Coach", first.revision);
  const reordered = await savePlaylist(owner, saved, {
    ...saved.draft.content, items: [original, anchor, rotate],
  });
  const live = await publishReviewed(owner, await reviewPlaylist(owner, reordered));
  const latest = await republishScenario(owner, await saveDraftFixture(owner, flank, {
    ...flank.draft.content, title: "Flank revised" + suffix,
  }));
  await saveProfile(owner, "Rotation Coach", second.revision);
  const draft = await savePlaylist(owner, live, {
    ...live.draft.content, items: [anchor, rotate, original],
  });
  return {
    id: saved.id,
    title: saved.draft.content.title,
    saved: {
      session: session.id, answered: 1, version: saved.publication.currentVersion,
      credit: "Anchor Coach", order: ["Anchor", "Flank"], items: saved.draft.content.items,
    },
    current: {
      version: live.publication.currentVersion, credit: "Flank Coach",
      order: ["Flank", "Anchor", "Rotate"], items: live.draft.content.items,
    },
    draft: {
      revision: draft.revision, credit: "Rotation Coach",
      order: ["Anchor", "Rotate", "Flank"], items: draft.draft.content.items,
    },
    latest: { ...selected(latest), title: latest.draft.content.title },
    withdraw: anchor.scenarioId,
  };
}

export async function playlistEditor(creator: TestUser, publisher: TestUser, returning: TestUser) {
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
    versions: await playlistVersions(publisher, returning),
    conflicts,
  };
}
