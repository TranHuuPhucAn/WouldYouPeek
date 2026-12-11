import { usesSampleData, requestSampleData } from "./sample-request";
import { compareSessionDates } from "@/lib/session/compare-session-dates";
import {
  readSessionSnapshot,
  isSessionDate,
} from "@/lib/session/read-session-snapshot";
import {
  parseSessionTarget,
  sessionMetadata,
  parseSessionSummary,
} from "./session-validation";
export { parseSessionTarget, parseSessionSummary } from "./session-validation";
import { isUuid } from "@/lib/validation";
import type {
  AdvanceSessionRequest,
  AnswerSessionRequest,
  CreateSessionResponse,
  EndSessionRequest,
  SessionHistoryResponse,
  SessionMutationResponse,
  SessionSnapshot,
  StartSessionRequest,
} from "@/contracts/session";
import { ApiClientError, readApiResponse } from "./api-response";
import {
  invalidResponse,
  isRecord,
  parseAnswerResponse,
  parseChallengeDetail,
  validateAnswerForChallenge,
} from "./challenge-validation";

export { isUuid } from "@/lib/validation";
export const isDate = isSessionDate;
const isCount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0;

export function parseSessionSnapshot(
  value: unknown,
  expectedId?: string,
): SessionSnapshot {
  if (!isRecord(value) || (expectedId && value.id !== expectedId))
    invalidResponse();
  return readSessionSnapshot(
    value,
    sessionMetadata(value),
    (item) => {
      if (
        !isRecord(item) ||
        !isUuid(item.id) ||
        typeof item.position !== "number"
      )
        invalidResponse();
      const challenge = parseChallengeDetail(item.challenge);
      const { id, position, answer } = item;
      if (answer === null) return { id, position, challenge, answer };
      if (
        !isRecord(answer) ||
        !isUuid(answer.id) ||
        typeof answer.answeredAt !== "string"
      )
        invalidResponse();
      const result = parseAnswerResponse(answer.result);
      validateAnswerForChallenge(result, challenge);
      return {
        id,
        position,
        challenge,
        answer: { id: answer.id, answeredAt: answer.answeredAt, result },
      };
    },
    invalidResponse,
  );
}

function sameJsonValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left) || Array.isArray(right))
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((item, i) => sameJsonValue(item, right[i]))
    );
  if (!isRecord(left) || !isRecord(right)) return false;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every(
      (key) =>
        Object.hasOwn(right, key) && sameJsonValue(left[key], right[key]),
    )
  );
}

/** A saved run keeps its original scenario versions across every command. */
export function validateSessionContinuity(
  next: SessionSnapshot,
  previous: SessionSnapshot,
): void {
  const replayed =
    (next.replayRevisions ?? 0) > (previous.replayRevisions ?? 0) &&
    next.revision > previous.revision &&
    previous.status === "in_progress";
  if (
    (next.replayRevisions ?? 0) < (previous.replayRevisions ?? 0) ||
    next.id !== previous.id ||
    (next.createdAt !== previous.createdAt &&
      !(
        replayed &&
        next.target.kind === "scenario" &&
        compareSessionDates(next.createdAt, previous.updatedAt) >= 0
      )) ||
    next.revision < previous.revision ||
    compareSessionDates(next.updatedAt, previous.updatedAt) < 0 ||
    (next.revision === previous.revision &&
      (next.phase !== previous.phase ||
        next.currentIndex !== previous.currentIndex ||
        next.status !== previous.status ||
        next.updatedAt !== previous.updatedAt)) ||
    (previous.status !== "in_progress" &&
      (next.status !== previous.status ||
        next.revision !== previous.revision ||
        next.completedAt !== previous.completedAt ||
        next.endedAt !== previous.endedAt ||
        next.updatedAt !== previous.updatedAt)) ||
    next.title !== previous.title ||
    JSON.stringify(next.playlist) !== JSON.stringify(previous.playlist) ||
    JSON.stringify(next.target) !== JSON.stringify(previous.target) ||
    next.items.length !== previous.items.length ||
    next.items.some((item, index) => {
      const before = previous.items[index];
      return (
        item.id !== before.id ||
        item.position !== before.position ||
        item.challenge.id !== before.challenge.id ||
        item.challenge.contentVersion !== before.challenge.contentVersion ||
        !sameJsonValue(item.challenge, before.challenge) ||
        (before.answer !== null &&
          !(replayed && index === previous.currentIndex) &&
          !sameJsonValue(item.answer, before.answer)) ||
        (next.revision === previous.revision &&
          !sameJsonValue(item.answer, before.answer)) ||
        (previous.status !== "in_progress" &&
          before.answer === null &&
          item.answer !== null)
      );
    })
  )
    invalidResponse();
}

export function parseSessionHistory(value: unknown): SessionHistoryResponse {
  if (
    !isRecord(value) ||
    !Array.isArray(value.sessions) ||
    !(
      value.nextCursor === null ||
      (typeof value.nextCursor === "string" && value.nextCursor.length > 0)
    )
  )
    invalidResponse();
  const sessions = value.sessions.map(parseSessionSummary);
  if (new Set(sessions.map((item) => item.id)).size !== sessions.length)
    invalidResponse();
  return { sessions, nextCursor: value.nextCursor };
}
function mutation(value: unknown, id?: string): SessionMutationResponse {
  if (!isRecord(value) || typeof value.replayed !== "boolean")
    invalidResponse();
  return {
    session: parseSessionSnapshot(value.session, id),
    replayed: value.replayed,
  };
}
async function request(url: string, signal?: AbortSignal, body?: unknown) {
  if (usesSampleData())
    return requestSampleData(
      url,
      body === undefined ? "GET" : "POST",
      body,
      signal,
    );
  return readApiResponse(
    await fetch(url, {
      cache: "no-store",
      signal,
      ...(body === undefined
        ? {}
        : {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }),
    }),
  );
}
function requireCommand(requestId: unknown, revision?: unknown) {
  if (!isUuid(requestId) || (revision !== undefined && !isCount(revision)))
    throw new ApiClientError(
      "INVALID_REQUEST",
      "This action couldn’t be prepared. Reload and try again.",
      400,
    );
}
function requireId(id: string) {
  if (!isUuid(id))
    throw new ApiClientError(
      "INVALID_REQUEST",
      "This session isn’t available.",
      400,
    );
}

export async function createOrResumeSession(
  input: StartSessionRequest,
  signal?: AbortSignal,
): Promise<CreateSessionResponse> {
  requireCommand(input.requestId);
  if (input.target !== undefined) parseSessionTarget(input.target);
  if (
    input.target?.kind === "playlist"
      ? !isUuid(input.expectedPublicationVersion)
      : input.expectedPublicationVersion !== undefined
  )
    throw new ApiClientError(
      "INVALID_REQUEST",
      "Refresh the playlist preview before starting.",
      400,
    );
  const value = await request("/api/sessions", signal, input);
  if (!isRecord(value) || typeof value.created !== "boolean") invalidResponse();
  const result = { ...mutation(value), created: value.created };
  const resumesCurrentScenario =
    !result.created &&
    input.target?.kind === "scenario" &&
    result.session.target.kind !== "scenario" &&
    result.session.status === "in_progress" &&
    result.session.currentIndex !== null &&
    result.session.items[result.session.currentIndex].challenge.id ===
      input.target.scenarioId;
  if (
    input.target &&
    !resumesCurrentScenario &&
    JSON.stringify(input.target) !== JSON.stringify(result.session.target)
  )
    invalidResponse();
  if (
    input.target?.kind === "playlist" &&
    result.created &&
    result.session.playlist?.publicationVersion !==
      input.expectedPublicationVersion
  )
    invalidResponse();
  return result;
}
export async function getSession(id: string, signal?: AbortSignal) {
  requireId(id);
  return parseSessionSnapshot(
    await request(`/api/sessions/${encodeURIComponent(id)}`, signal),
    id,
  );
}
export async function listSessions(
  cursor?: string | null,
  signal?: AbortSignal,
) {
  return parseSessionHistory(
    await request(
      `/api/sessions${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
      signal,
    ),
  );
}
export async function answerSessionItem(
  sessionId: string,
  itemId: string,
  input: AnswerSessionRequest,
  signal?: AbortSignal,
) {
  requireId(sessionId);
  requireId(itemId);
  requireCommand(input.requestId, input.expectedRevision);
  if (typeof input.optionId !== "string" || !input.optionId.trim())
    throw new ApiClientError("INVALID_REQUEST", "Choose an option first.", 400);
  const result = mutation(
    await request(
      `/api/sessions/${encodeURIComponent(sessionId)}/items/${encodeURIComponent(itemId)}/answer`,
      signal,
      input,
    ),
    sessionId,
  );
  const item = result.session.items.find((item) => item.id === itemId);
  if (!item?.answer || item.answer.result.selectedOptionId !== input.optionId)
    invalidResponse();
  return result;
}
export async function advanceSession(
  sessionId: string,
  input: AdvanceSessionRequest,
  signal?: AbortSignal,
) {
  requireId(sessionId);
  requireId(input.fromItemId);
  requireCommand(input.requestId, input.expectedRevision);
  const result = mutation(
    await request(
      `/api/sessions/${encodeURIComponent(sessionId)}/advance`,
      signal,
      input,
    ),
    sessionId,
  );
  const item = result.session.items.find(
    (item) => item.id === input.fromItemId,
  );
  if (
    !item?.answer ||
    (result.session.status === "in_progress" &&
      result.session.currentIndex! <= item.position)
  )
    invalidResponse();
  return result;
}

export async function endSession(
  sessionId: string,
  input: EndSessionRequest,
  signal?: AbortSignal,
) {
  requireId(sessionId);
  requireCommand(input.requestId, input.expectedRevision);
  const result = mutation(
    await request(
      `/api/sessions/${encodeURIComponent(sessionId)}/end`,
      signal,
      input,
    ),
    sessionId,
  );
  if (result.session.status !== "ended") invalidResponse();
  return result;
}
