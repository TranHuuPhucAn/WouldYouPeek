import { afterEach, expect, it, vi } from "vitest";
import { isSamplePreview } from "@/lib/sample-preview/mode";
import { draftId } from "@/lib/sample-preview/store";
import {
  REVIEW_CHECKLIST_KEYS,
  type ReviewChecklist,
} from "@/contracts/creator";
import {
  getCreatorScenario,
  listCreatorScenarios,
  createCreatorScenario,
  saveCreatorScenario,
  getCreatorReview,
  reviewCreatorScenario,
  publishCreatorScenario,
  unpublishCreatorScenario,
} from "@/lib/client/creator-api";
import { getLibraryScenario, replayScenario } from "@/lib/client/library-api";
import {
  createOrResumeSession,
  answerSessionItem,
  advanceSession,
  listSessions,
  getSession,
} from "@/lib/client/session-api";

afterEach(() => {
  delete document.documentElement.dataset.samplePreview;
  localStorage.clear();
});
it.each([
  ["preview", "feature/editor", true],
  ["preview", "dev", false],
  ["preview", "main", false],
  ["preview", "login/reset", false],
  ["preview", "dev-tools", true],
  ["preview", "", false],
  ["production", "feature/editor", false],
  ["development", "feature/editor", false],
])("selects sample mode for %s on %s", (environment, branch, expected) => {
  expect(isSamplePreview(String(environment), String(branch))).toBe(expected);
});

it("publishes a draft, completes it, and reads persisted history without a network request", async () => {
  document.documentElement.dataset.samplePreview = "feature/editor";
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Unexpected network request");
    }),
  );
  vi.stubGlobal("navigator", {
    locks: {
      request: (_key: string, work: () => unknown) => Promise.resolve(work()),
    },
  });
  const requestId = () => crypto.randomUUID();
  const draft = await getCreatorScenario(draftId);
  const content = {
    ...draft.draft.content,
    title: "Practice after the update",
  };
  const saved = await saveCreatorScenario(draftId, {
    requestId: requestId(),
    expectedRevision: draft.revision,
    content,
  });
  expect((await getCreatorScenario(draftId)).draft.content.title).toBe(
    content.title,
  );
  const preview = await getCreatorReview(draftId, saved.scenario.revision);
  const checklist = Object.fromEntries(
    REVIEW_CHECKLIST_KEYS.map((key) => [key, true]),
  ) as ReviewChecklist;
  const reviewed = await reviewCreatorScenario(draftId, {
    requestId: requestId(),
    expectedRevision: preview.scenario.revision,
    checklist,
  });
  const published = await publishCreatorScenario(draftId, {
    requestId: requestId(),
    expectedRevision: reviewed.scenario.revision,
    reviewId: reviewed.scenario.review!.id,
  });
  expect((await getLibraryScenario(draftId)).title).toBe(content.title);
  expect(
    await listCreatorScenarios(null, "published", undefined, "AFTER"),
  ).toMatchObject({
    scenarios: [{ id: draftId, savedAt: saved.scenario.draft.savedAt }],
  });
  expect(
    (await listCreatorScenarios(null, "published", undefined, "Missing"))
      .scenarios,
  ).toEqual([]);
  expect(
    (await listCreatorScenarios(null, "withdrawn", undefined, "after"))
      .scenarios,
  ).toEqual([]);
  await expect(
    createOrResumeSession({
      requestId: requestId(),
      target: { kind: "scenario", scenarioId: draftId },
      expectedContentVersion: "stale",
    }),
  ).rejects.toMatchObject({ code: "SCENARIO_CHANGED" });
  const { session, created } = await createOrResumeSession({
    requestId: requestId(),
    expectedContentVersion: (await getLibraryScenario(draftId)).contentVersion,
    target: { kind: "scenario", scenarioId: draftId },
  });
  expect(created).toBe(true);
  const item = session.items[0];
  const answered = await answerSessionItem(session.id, item.id, {
    requestId: requestId(),
    expectedRevision: session.revision,
    optionId: item.challenge.options[0].id,
  });
  await replayScenario("sample", draftId, requestId(), {
    id: session.id,
    revision: answered.session.revision,
  });
  const restarted = await getSession(session.id);
  expect(restarted.phase).toBe("setup");
  expect(restarted.items[0].answer).toBeNull();
  const replayed = await answerSessionItem(session.id, item.id, {
    requestId: requestId(),
    expectedRevision: restarted.revision,
    optionId: item.challenge.options[1].id,
  });
  expect(
    await replayScenario("sample", draftId, requestId(), {
      id: session.id,
      revision: answered.session.revision,
    }),
  ).toEqual({ error: "The session changed. Reload to continue." });
  expect(await getSession(session.id)).toEqual(replayed.session);
  await advanceSession(session.id, {
    requestId: requestId(),
    expectedRevision: replayed.session.revision,
    fromItemId: item.id,
  });
  expect((await getSession(session.id)).phase).toBe("completed");
  expect((await listSessions()).sessions[0]).toMatchObject({
    id: session.id,
    title: content.title,
    status: "completed",
    answeredCount: 1,
  });
  const withdrawn = await unpublishCreatorScenario(draftId, {
    requestId: requestId(),
    expectedRevision: published.scenario.revision,
  });
  expect((await getCreatorScenario(draftId)).review).toBeNull();
  await expect(
    publishCreatorScenario(draftId, {
      requestId: requestId(),
      expectedRevision: withdrawn.scenario.revision,
      reviewId: reviewed.scenario.review!.id,
    }),
  ).rejects.toMatchObject({ status: 400 });
  expect((await getSession(session.id)).phase).toBe("completed");
  document.documentElement.dataset.samplePreview = "feature/another";
  expect((await listSessions()).sessions.map((s) => s.target)).toEqual([
    { kind: "scenario", scenarioId: "bind-classic-contact" },
  ]);
  expect((await getCreatorScenario(draftId)).draft.content.title).not.toBe(
    content.title,
  );
});

it("remembers populated creations across intervening sample drafts and rejects conflicting retries", async () => {
  document.documentElement.dataset.samplePreview = "feature/editor";
  vi.stubGlobal("navigator", {
    locks: { request: async (_key: string, work: () => unknown) => work() },
  });
  const content = (await getCreatorScenario(draftId)).draft.content;
  const command = { requestId: crypto.randomUUID(), content };
  const first = await createCreatorScenario(command);
  await createCreatorScenario({ ...command, requestId: crypto.randomUUID() });
  expect((await createCreatorScenario(command)).scenario.id).toBe(
    first.scenario.id,
  );
  await expect(
    createCreatorScenario({
      ...command,
      content: { ...content, title: "Another title" },
    }),
  ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
});
