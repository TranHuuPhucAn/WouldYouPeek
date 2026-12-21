import type { Progress } from "@/contracts/progress";
import type { ReplayConfirmation, ReplayResult } from "@/contracts/library";
import { usesSampleData, requestSampleData } from "./sample-request";
import { isOneOf } from "@/lib/validation";
import type {
  LibraryListResponse,
  LibraryScenarioPreview,
} from "@/contracts/library";
import { ApiClientError, readApiResponse } from "./api-response";
import {
  invalidResponse,
  isRecord,
  parseChallengePreview,
} from "./challenge-validation";
import { isDate, isUuid } from "./session-api";
import {
  isPlayerRowCursor,
  LIBRARY_ROW_LIMIT,
  type PlayerGroup,
  type PlayerListResponse,
} from "@/contracts/player";
import { isScenarioId } from "@/lib/scenario-id";
import { parsePlayerSummary } from "./player-validation";
export function parseLibraryEntry(
  value: unknown,
  expectedId?: string,
): LibraryScenarioPreview {
  if (
    !isRecord(value) ||
    !isScenarioId(value.id) ||
    (expectedId && value.id !== expectedId) ||
    typeof value.contentVersion !== "string" ||
    !value.contentVersion.trim() ||
    value.contentVersion.length > 100 ||
    !isOneOf(value.provenance, ["ai", "creator", "ai-assisted"]) ||
    !isOneOf(value.editorialOrigin, ["curated", "creator"]) ||
    (value.publishedAt !== null && !isDate(value.publishedAt))
  )
    invalidResponse();
  const {
    provenance,
    publishedAt,
    editorialOrigin,
    player,
    contentVersion,
    ...preview
  } = value;
  return {
    ...parseChallengePreview(preview),
    contentVersion,
    provenance: provenance as LibraryScenarioPreview["provenance"],
    editorialOrigin:
      editorialOrigin as LibraryScenarioPreview["editorialOrigin"],
    player: parsePlayerSummary(player),
    publishedAt,
  };
}
function parseListedScenario(
  value: unknown,
): LibraryListResponse["scenarios"][number] {
  if (!isRecord(value)) invalidResponse();
  const { progress, ...preview } = value;
  if (progress === undefined) return parseLibraryEntry(preview);
  if (progress !== "completed" && progress !== "in-progress") invalidResponse();
  return { ...parseLibraryEntry(preview), progress };
}

export function parseLibraryPage(value: unknown): LibraryListResponse {
  if (
    !isRecord(value) ||
    Object.keys(value).some(
      (key) => !["scenarios", "nextCursor"].includes(key),
    ) ||
    !Array.isArray(value.scenarios) ||
    value.scenarios.length > 50 ||
    !(
      value.nextCursor === null ||
      (typeof value.nextCursor === "string" &&
        value.nextCursor.length > 0 &&
        value.nextCursor.length <= 1024)
    )
  )
    invalidResponse();
  const scenarios = value.scenarios.map(parseListedScenario);
  if (new Set(scenarios.map((item) => item.id)).size !== scenarios.length)
    invalidResponse();
  return { scenarios, nextCursor: value.nextCursor };
}
export async function listLibraryScenarios(
  {
    progress,
    untouched,
    cursor = null,
    playerId,
    query: playerQuery,
  }: {
    progress?: Progress;
    query?: string;
    untouched?: boolean;
    cursor?: string | null;
    playerId?: string;
  } = {},
  signal?: AbortSignal,
) {
  if (playerId !== undefined && !isUuid(playerId)) invalidResponse();
  const query = new URLSearchParams();
  if (progress) query.set("progress", progress);
  if (playerQuery) query.set("query", playerQuery);
  if (untouched) query.set("untouched", "1");
  if (cursor) query.set("cursor", cursor);
  if (playerId) query.set("playerId", playerId);
  return parseLibraryPage(
    await readApiResponse(
      await fetch(`/api/library/scenarios${query.size ? `?${query}` : ""}`, {
        cache: "no-store",
        signal,
      }),
    ),
  );
}

export function parsePlayerGroup(value: unknown): PlayerGroup {
  if (
    !isRecord(value) ||
    Object.keys(value).some(
      (key) =>
        !["player", "scenarioCount", "scenarios", "nextCursor"].includes(key),
    ) ||
    !isPlayerRowCursor(value.nextCursor) ||
    !Number.isSafeInteger(value.scenarioCount) ||
    Number(value.scenarioCount) < 1 ||
    !Array.isArray(value.scenarios) ||
    value.scenarios.length < 1 ||
    value.scenarios.length > LIBRARY_ROW_LIMIT ||
    value.scenarios.length > Number(value.scenarioCount)
  )
    invalidResponse();
  const player = parsePlayerSummary(value.player);
  const scenarios = value.scenarios.map(parseListedScenario);
  if (
    scenarios.some((item) => item.player.id !== player.id) ||
    new Set(scenarios.map((item) => item.id)).size !== scenarios.length
  )
    invalidResponse();
  return {
    player,
    scenarios,
    ...(value.nextCursor !== undefined && {
      nextCursor: value.nextCursor,
    }),
    scenarioCount: value.scenarioCount as number,
  };
}

export function parsePlayerListResponse(value: unknown): PlayerListResponse {
  if (
    !isRecord(value) ||
    Object.keys(value).some(
      (key) => !["players", "nextCursor"].includes(key),
    ) ||
    !Array.isArray(value.players) ||
    value.players.length > 12 ||
    !(
      value.nextCursor === null ||
      (typeof value.nextCursor === "string" &&
        value.nextCursor.length > 0 &&
        value.nextCursor.length <= 1024)
    )
  )
    invalidResponse();
  const players = value.players.map(parsePlayerGroup);
  if (new Set(players.map((group) => group.player.id)).size !== players.length)
    invalidResponse();
  return { players, nextCursor: value.nextCursor };
}

export async function listLibraryPlayers(
  {
    query = "",
    rows,
    progress,
    untouched,
    cursor = null,
  }: {
    progress?: Progress;
    rows?: boolean;
    untouched?: boolean;
    query?: string;
    cursor?: string | null;
  } = {},
  signal?: AbortSignal,
) {
  const params = new URLSearchParams();
  if (progress) params.set("progress", progress);
  if (rows) params.set("rows", "1");
  if (untouched) params.set("untouched", "1");
  if (query) params.set("query", query);
  if (cursor) params.set("cursor", cursor);
  if (usesSampleData())
    return parsePlayerListResponse(
      await requestSampleData(
        `/api/library/players?${params}`,
        "GET",
        undefined,
        signal,
      ),
    );
  return parsePlayerListResponse(
    await readApiResponse(
      await fetch(`/api/library/players${params.size ? `?${params}` : ""}`, {
        cache: "no-store",
        signal,
      }),
    ),
  );
}
export async function getLibraryScenario(id: string, signal?: AbortSignal) {
  if (usesSampleData())
    return parseLibraryEntry(
      await requestSampleData(
        `/api/library/scenarios/${encodeURIComponent(id)}`,
        "GET",
        undefined,
        signal,
      ),
      id,
    );
  return parseLibraryEntry(
    await readApiResponse(
      await fetch(`/api/library/scenarios/${encodeURIComponent(id)}`, {
        cache: "no-store",
        signal,
      }),
    ),
    id,
  );
}

export async function replayScenario(
  viewerId: string,
  scenarioId: string,
  requestId: string,
  active?: ReplayConfirmation,
  replacement?: import("@/contracts/session").ReplacementConfirmation,
): Promise<ReplayResult> {
  if (usesSampleData()) {
    if (!active) {
      const { createOrResumeSession } = await import("./session-api");
      const result = await createOrResumeSession({
        requestId,
        target: { kind: "scenario", scenarioId },
      });
      return { sessionId: result.session.id };
    }
    try {
      await requestSampleData(`/api/sessions/${active.id}/replay`, "POST", {
        requestId,
        expectedRevision: active.revision,
        scenarioId,
      });
    } catch (error) {
      if (error instanceof ApiClientError && error.code === "SESSION_CONFLICT")
        return { error: error.message };
      throw error;
    }
    return { sessionId: active.id };
  }
  const { replayItem } = await import("@/app/library/replay-action");
  if (replacement)
    return replayItem(
      viewerId,
      "scenario",
      scenarioId,
      requestId,
      active,
      replacement,
    );
  return replayItem(viewerId, "scenario", scenarioId, requestId, active);
}
