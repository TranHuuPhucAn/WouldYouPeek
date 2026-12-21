import "server-only";
import { readSessionSummary } from "@/lib/session/read-session-summary";
import { readSessionSnapshot } from "@/lib/session/read-session-snapshot";
import type { ChallengeDetail, ChallengePreview } from "@/contracts/challenge";
import type {
  SavedAnswer,
  SessionSnapshot,
  SessionSummary,
  SessionMutationResponse,
  CreateSessionResponse,
  SessionHistoryResponse,
} from "@/contracts/session";
import {
  parseChallengeDetail,
  parseChallengePreview,
  parseAnswerResponse,
  validateAnswerForChallenge,
} from "@/lib/client/challenge-validation";
import { readSessionMetadata } from "@/lib/session/read-session-metadata";
import { ApiError } from "@/server/http";
import { isOneOf } from "@/lib/validation";
import { normalizeScenarioId } from "@/lib/scenario-id";
import { UUID_PATTERN } from "./validation";

function invalid(): never {
  throw new ApiError(
    "STORAGE_UNAVAILABLE",
    "Saved training could not be loaded. Please try again.",
  );
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
  return value as Record<string, unknown>;
}
function pick(value: unknown, keys: string[]) {
  const input = record(value);
  return Object.fromEntries(
    keys
      .filter((key) => input[key] !== undefined)
      .map((key) => [key, input[key]]),
  );
}
function id(value: unknown): string {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) invalid();
  return value;
}
function date(value: unknown): string {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value)))
    invalid();
  return value;
}
function integer(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    invalid();
  return value;
}
function boolean(value: unknown): boolean {
  if (typeof value !== "boolean") invalid();
  return value;
}
function sessionMetadata(input: Record<string, unknown>) {
  try {
    const metadata = readSessionMetadata(input);
    const { target } = metadata;
    if (target.kind === "scenario")
      target.scenarioId = normalizeScenarioId(target.scenarioId);
    if (target.kind === "playlist")
      target.playlistId = target.playlistId.toLowerCase();
    return metadata;
  } catch {
    return invalid();
  }
}
const summaryKeys = ["id", "title", "topic", "order", "mediaStatus"];
function media(value: unknown) {
  const input = record(value);
  return pick(
    input,
    input.kind === "youtube"
      ? ["kind", "videoId", "startSeconds", "endSeconds", "alt", "caption"]
      : input.kind === "uploaded-video"
        ? ["kind", "assetId", "startSeconds", "endSeconds", "alt", "caption"]
        : ["kind", "src", "alt", "caption"],
  );
}
function source(value: unknown) {
  return value === undefined
    ? undefined
    : pick(value, [
        "kind",
        "videoId",
        "assetId",
        "creditUrl",
        "url",
        "title",
        "uploader",
        "player",
        "matchType",
        "map",
        "agent",
        "round",
        "score",
        "side",
        "publishedDate",
        "dateNote",
      ]);
}
export function toChallengePreview(value: unknown): ChallengePreview {
  try {
    const input = record(value);
    return parseChallengePreview({
      ...pick(input, summaryKeys),
      context: input.context,
      setup: media(input.setup),
      ...(input.source === undefined ? {} : { source: source(input.source) }),
    });
  } catch {
    return invalid();
  }
}
export function toChallengeDetail(value: unknown): ChallengeDetail {
  try {
    const input = record(value);
    if (!Array.isArray(input.options)) invalid();
    return parseChallengeDetail({
      ...pick(input, [
        ...summaryKeys,
        "contentVersion",
        "context",
        "question",
        "knownFacts",
        "unknowns",
        "linkedScenarioId",
      ]),
      setup: media(input.setup),
      decision: pick(
        input.decision,
        record(input.decision).kind === "image"
          ? ["kind", "imageUrl", "alt"]
          : ["kind", "atSeconds", "alt"],
      ),
      ...(input.source === undefined ? {} : { source: source(input.source) }),
      options: input.options.map((option) => pick(option, ["id", "label"])),
    });
  } catch {
    return invalid();
  }
}
export function toSavedAnswer(
  value: unknown,
  challenge: ChallengeDetail,
): SavedAnswer {
  try {
    const input = record(value),
      result = record(input.result);
    if (!Array.isArray(result.optionFeedback)) invalid();
    const answer = parseAnswerResponse({
      ...pick(result, [
        "challengeId",
        "contentVersion",
        "selectedOptionId",
        "selectedAssessment",
        "recommendedOptionIds",
        "takeaway",
        "outcomeText",
        "matchesPro",
      ]),
      reveal: media(result.reveal),
      optionFeedback: result.optionFeedback.map((feedback) =>
        pick(feedback, [
          "optionId",
          "assessment",
          "explanation",
          "acceptableWhen",
          "risks",
        ]),
      ),
      ...(result.observedAction === undefined
        ? {}
        : {
            observedAction: pick(result.observedAction, [
              "optionId",
              "description",
            ]),
          }),
      ...(result.analysis === undefined
        ? {}
        : {
            analysis: pick(result.analysis, [
              "author",
              "notice",
              "rationale",
              "limitations",
            ]),
          }),
    });
    validateAnswerForChallenge(answer, challenge);
    return {
      id: id(input.id),
      answeredAt: date(input.answeredAt),
      result: answer,
    };
  } catch {
    return invalid();
  }
}
export function toSessionSnapshot(value: unknown): SessionSnapshot {
  const input = record(value);
  return readSessionSnapshot(
    input,
    sessionMetadata(input),
    (value) => {
      const item = record(value);
      const challenge = toChallengeDetail(item.challenge);
      return {
        id: id(item.id),
        position: integer(item.position),
        challenge,
        answer:
          item.answer === null ? null : toSavedAnswer(item.answer, challenge),
      };
    },
    invalid,
  );
}
export function toSessionSummary(value: unknown): SessionSummary {
  const input = record(value);
  return readSessionSummary(input, sessionMetadata(input), invalid);
}
export function toMutationResponse(value: unknown): SessionMutationResponse {
  const input = record(value);
  return {
    session: toSessionSnapshot(input.session),
    replayed: boolean(input.replayed),
  };
}
export function toCreateResponse(value: unknown): CreateSessionResponse {
  const input = record(value);
  return { ...toMutationResponse(input), created: boolean(input.created) };
}
export function toHistoryResponse(value: unknown): SessionHistoryResponse {
  const input = record(value);
  if (!Array.isArray(input.sessions)) invalid();
  return {
    sessions: input.sessions.map(toSessionSummary),
    nextCursor: input.nextCursor === null ? null : id(input.nextCursor),
  };
}

export function toScenarioHistory(
  value: unknown,
): import("@/contracts/history").ScenarioHistory {
  const input = record(value);
  if (!Array.isArray(input.scenarios) || !Array.isArray(input.runs)) invalid();
  return {
    hasSessions: boolean(input.hasSessions),
    runs: input.runs.map((run: unknown) => {
      const row = record(run);
      if (typeof row.description !== "string") invalid();
      const tags = row.mapsAndAgents;
      if (!Array.isArray(tags) || !tags.every((tag) => typeof tag === "string"))
        invalid();
      return {
        ...toSessionSummary(row),
        mapsAndAgents: tags,
        accessedAt: date(row.accessedAt),
        description: row.description,
        replayAvailable: boolean(row.replayAvailable),
      };
    }),
    scenarios: input.scenarios.map((value: unknown) => {
      const row = record(value);
      if (
        typeof row.scenarioId !== "string" ||
        typeof row.title !== "string" ||
        typeof row.topic !== "string" ||
        typeof row.context !== "string" ||
        typeof row.players !== "string" ||
        !isOneOf(row.editorialOrigin, ["curated", "creator"]) ||
        !isOneOf(row.provenance, ["ai", "ai-assisted", "creator"])
      )
        invalid();
      const active = row.active === null ? null : record(row.active);
      return {
        scenarioId: normalizeScenarioId(row.scenarioId),
        title: row.title,
        topic: row.topic,
        context: row.context,
        players: row.players,
        editorialOrigin: row.editorialOrigin,
        provenance: row.provenance,
        sessionId: id(row.sessionId),
        accessedAt: date(row.accessedAt),
        completed: boolean(row.completed),
        reviewRevision:
          row.reviewRevision === null ? undefined : integer(row.reviewRevision),
        active: active && {
          id: id(active.id),
          revision: integer(active.revision),
        },
        replayAvailable: boolean(row.replayAvailable),
      };
    }),
  };
}
