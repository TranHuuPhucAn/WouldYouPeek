import type { CreatorScenarioSnapshot } from "../../src/contracts/creator";
import {
  createDraftFixture,
  publishScenarioFixture,
  reviewDraftFixture,
  saveDraftFixture,
  validContent,
} from "../../tests/integration/helpers/creator-scenarios";
import { withdrawScenario } from "../../tests/integration/helpers/playlists";
import type { TestUser } from "../../tests/integration/helpers/test-users";

function example({ id, draft, revision }: CreatorScenarioSnapshot) {
  return { id, title: draft.content.title, revision };
}

export async function scenarioCatalogue(creator: TestUser, other: TestUser) {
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
  const withdrawn = await withdrawScenario(creator, await publish("Late flank"));

  const unpublished = practiceCount + [later, ready, reviewed, incomplete].length;
  const published = [live, incompleteRevision, readyRevision].length;
  return {
    query, noMatch: "Glacier",
    counts: { all: unpublished + published + 1, unpublished, published, withdrawn: 1 },
    later: example(later), other: example(overlap),
    ready: example(ready), reviewed: example(reviewed), incomplete: example(incomplete),
    live: example(live), incompleteRevision, readyRevision, withdrawn: example(withdrawn),
  };
}
