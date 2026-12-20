import { ApiClientError } from "@/lib/client/api-response";
import {
  createEmptyDraft,
  normalizeDraftContent,
  validateDraftContent,
  validatePublishContent,
} from "@/lib/creator/content";
import {
  REVIEW_CHECKLIST_KEYS,
  type CreatorDraftContent,
  type CreatorMutationResponse,
  type ReviewChecklist,
} from "@/contracts/creator";
import type { SessionSnapshot, SessionTarget } from "@/contracts/session";
import {
  catalogue,
  changeState,
  history,
  readState,
  summary,
  type SampleState,
} from "./store";
import { libraryEntry, makeDraft, playable } from "./scenarios";

export function creatorList(
  state: SampleState,
  filter: string | null = "all",
  title = "",
) {
  const query = title.trim().toLowerCase();
  const scenarios = Object.values(state.drafts)
    .filter((s) => s.draft.content.title.toLowerCase().includes(query))
    .filter(
      (s) =>
        !filter ||
        filter === "all" ||
        (filter === "unpublished"
          ? s.publication.state === "never_published"
          : s.publication.state === filter),
    )
    .map((s) => ({
      id: s.id,
      title: s.draft.content.title,
      revision: s.revision,
      draftRevision: s.draft.revision,
      canReview: s.readiness.canReview,
      reviewed: !!s.review,
      publication: s.publication,
      createdAt: s.draft.savedAt,
      savedAt: s.draft.savedAt,
      updatedAt: s.updatedAt,
    }));
  return { scenarios, nextCursor: null };
}
function fail(code: string, message: string, status = 409): never {
  throw new ApiClientError(code, message, status);
}
export function reviewPreview(s: ReturnType<typeof makeDraft>) {
  return {
    scenario: s,
    ...playable(s.id, `draft-${s.draft.revision}`, s.draft.content),
  };
}
type Command = {
  requestId: string;
  expectedRevision?: number;
  target?: SessionTarget;
  expectedContentVersion?: string;
  content?: CreatorDraftContent;
  checklist?: ReviewChecklist;
  reviewId?: string;
  optionId?: string;
  fromItemId?: string;
  scenarioId?: string;
};

function creatorCommand(
  state: SampleState,
  id: string | undefined,
  action: string | undefined,
  method: string,
  body: Command,
  now: string,
) {
  if (!id) {
    if (body.content && validatePublishContent(body.content).length)
      fail("INVALID_REQUEST", "Complete the draft fields.", 400);
    const scenario = makeDraft(
      crypto.randomUUID(),
      body.content ? normalizeDraftContent(body.content) : createEmptyDraft(),
      now,
    );
    state.drafts[scenario.id] = scenario;
    return { scenario, replayed: false, publishedVersion: null };
  }
  const s = state.drafts[id];
  if (!s) fail("SCENARIO_NOT_FOUND", "Scenario unavailable.", 404);
  if (body.expectedRevision !== s.revision)
    fail("SCENARIO_CONFLICT", "The draft changed. Reload it to continue.");
  let publishedVersion: string | null = null;
  if (
    method === "PUT" &&
    !action &&
    body.content &&
    !validateDraftContent(body.content).length
  ) {
    const content = normalizeDraftContent(body.content);
    const issues = validatePublishContent(content);
    s.draft = { content, revision: s.draft.revision + 1, savedAt: now };
    s.review = null;
    s.readiness = { issues, canReview: !issues.length };
    s.publication.hasUnpublishedChanges = s.publication.currentVersion !== null;
  } else if (
    action === "review" &&
    s.readiness.canReview &&
    body.checklist &&
    REVIEW_CHECKLIST_KEYS.every((key) => body.checklist?.[key] === true)
  ) {
    s.review = {
      id: crypto.randomUUID(),
      draftRevision: s.draft.revision,
      reviewedAt: now,
      checklist: body.checklist,
    };
  } else if (
    action === "publish" &&
    s.review &&
    s.review.id === body.reviewId
  ) {
    const content = s.draft.content;
    publishedVersion = `creator-${s.revision + 1}`;
    const playerId =
      Object.values(state.publications).find(
        (p) =>
          p.content.source.player.toLowerCase() ===
          content.source.player.toLowerCase(),
      )?.playerId ?? crypto.randomUUID();
    state.publications[id] = {
      content,
      version: publishedVersion,
      publishedAt: now,
      playerId,
    };
    Object.assign(s.publication, {
      state: "published",
      currentVersion: publishedVersion,
      publishedAt: now,
      hasUnpublishedChanges: false,
    });
  } else if (action === "unpublish" && s.publication.state === "published") {
    delete state.publications[id];
    s.publication.state = "withdrawn";
    s.review = null;
  } else
    fail("INVALID_REQUEST", "The draft is not ready for this action.", 400);
  s.revision++;
  s.updatedAt = now;
  return { scenario: s, replayed: false, publishedVersion };
}

function sessionCommand(
  state: SampleState,
  parts: string[],
  body: Command,
  now: string,
) {
  const [id, action, itemId] = parts;
  if (!id) {
    const target = body.target;
    if (target?.kind !== "scenario" || !state.publications[target.scenarioId])
      fail("SCENARIO_UNAVAILABLE", "Choose a published scenario.", 404);
    const active = Object.values(state.runs).find(
      (r) => r.session.status === "in_progress",
    )?.session;
    if (active) {
      if (
        active.target.kind === "scenario" &&
        active.target.scenarioId === target.scenarioId
      )
        return { session: active, created: false, replayed: false };
      throw new ApiClientError(
        "ACTIVE_SESSION_EXISTS",
        "You already have a session in progress.",
        409,
        { activeSession: summary(active) },
      );
    }
    const publication = state.publications[target.scenarioId];
    if (
      body.expectedContentVersion !== undefined &&
      body.expectedContentVersion !== publication.version
    )
      fail(
        "SCENARIO_CHANGED",
        "The scenario has changed. Refresh the preview.",
      );
    const { challenge } = playable(
      target.scenarioId,
      publication.version,
      publication.content,
    );
    const session: SessionSnapshot = {
      id: crypto.randomUUID(),
      target,
      title: challenge.title,
      status: "in_progress",
      phase: "setup",
      revision: 0,
      currentIndex: 0,
      createdAt: now,
      updatedAt: now,
      completedAt: null,
      endedAt: null,
      items: [
        { id: crypto.randomUUID(), position: 0, challenge, answer: null },
      ],
    };
    state.runs[session.id] = { session, publication };
    return { session, created: true, replayed: false };
  }
  const run = state.runs[id];
  if (!run) fail("SESSION_NOT_FOUND", "Session unavailable.", 404);
  const { session, publication } = run,
    item = session.items[0];
  if (
    body.expectedRevision !== session.revision ||
    session.status !== "in_progress"
  )
    fail("SESSION_CONFLICT", "The session changed. Reload to continue.");
  if (
    action === "items" &&
    itemId === item.id &&
    parts[3] === "answer" &&
    session.phase === "setup"
  ) {
    const result = playable(
      item.challenge.id,
      publication.version,
      publication.content,
    ).feedbackByOption[body.optionId ?? ""];
    if (!result) fail("INVALID_OPTION", "Choose an available answer.", 400);
    item.answer = { id: crypto.randomUUID(), answeredAt: now, result };
    session.phase = "review";
  } else if (
    action === "advance" &&
    body.fromItemId === item.id &&
    session.phase === "review"
  ) {
    session.phase = session.status = "completed";
    session.completedAt = now;
    session.currentIndex = null;
  } else if (
    action === "replay" &&
    item.answer &&
    body.scenarioId === item.challenge.id
  ) {
    item.answer = null;
    session.phase = "setup";
    session.createdAt = now;
    session.replayRevisions = (session.replayRevisions ?? 0) + 2;
  } else if (action === "end" && !item.answer) {
    session.phase = session.status = "ended";
    session.endedAt = now;
    session.currentIndex = null;
  } else
    fail(
      "SESSION_CONFLICT",
      "This action is unavailable for the current session.",
    );
  session.updatedAt = now;
  session.revision++;
  return { session, replayed: false };
}

export async function sampleRequest(
  url: string,
  method: string,
  input?: unknown,
): Promise<unknown> {
  const path = new URL(url, "https://sample.invalid");
  const [, , group, ...resource] = path.pathname.split("/");
  const isCreator = group === "creator" && resource[0] === "scenarios";
  const parts = isCreator ? resource.slice(1) : resource;
  const [id, action] = parts;
  if (method === "GET") {
    const state = readState();
    if (isCreator) {
      if (!id)
        return creatorList(
          state,
          path.searchParams.get("status"),
          path.searchParams.get("query") ?? "",
        );
      const s = state.drafts[id];
      if (!s) fail("SCENARIO_NOT_FOUND", "Scenario unavailable.", 404);
      return action === "review" ? reviewPreview(s) : s;
    }
    if (group === "library" && id === "players")
      return {
        players: catalogue(
          state,
          path.searchParams.get("query") ?? "",
        ).groups.slice(0, 12),
        nextCursor: null,
      };
    if (group === "sessions")
      return id
        ? (state.runs[id]?.session ??
            fail("SESSION_NOT_FOUND", "Session unavailable.", 404))
        : { sessions: history(state), nextCursor: null };
    if (
      group === "library" &&
      id === "scenarios" &&
      action &&
      state.publications[action]
    )
      return libraryEntry(action, state.publications[action]);
    fail(
      "INVALID_REQUEST",
      "This feature is unavailable in the sample preview.",
      404,
    );
  }
  if (!isCreator && group !== "sessions")
    fail("INVALID_REQUEST", "Unsupported sample operation.", 404);
  const body = input as Command;
  return changeState((state) => {
    const creating = isCreator && !id;
    const scope = creating
      ? `${path.pathname}#${body.requestId}`
      : path.pathname;
    const last = state.lastCommands[scope];
    if (last && last.requestId === body.requestId) {
      if (!creating) return last.result;
      const receipt = last.result as CreatorMutationResponse;
      const content = body.content
        ? normalizeDraftContent(body.content)
        : createEmptyDraft();
      if (
        JSON.stringify(content) !==
        JSON.stringify(receipt.scenario.draft.content)
      )
        fail(
          "IDEMPOTENCY_CONFLICT",
          "This request already created a different draft.",
        );
      return {
        ...receipt,
        replayed: true,
        scenario: state.drafts[receipt.scenario.id],
      };
    }
    const now = new Date().toISOString();
    const result = isCreator
      ? creatorCommand(state, id, action, method, body, now)
      : sessionCommand(state, parts, body, now);
    state.lastCommands[scope] = {
      requestId: body.requestId,
      result: structuredClone(result),
    };
    return result;
  });
}
