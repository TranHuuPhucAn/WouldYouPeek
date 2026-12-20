import type { Progress } from "@/contracts/progress";
import "server-only";
import { ApiError } from "@/server/http";
import {
  parsePlayerId,
  parsePlayerQuery,
  parsePlayerCursor,
} from "./validation";
import { toPlayerSummary, toPlayerList } from "./projections";
import * as repository from "./repository";
export async function getPlayers({
  rows,
  untouched,
  progress,
  query: rawQuery,
  cursor: rawCursor,
}: {
  rows?: boolean;
  untouched?: boolean;
  progress?: Progress;
  query?: unknown;
  cursor?: unknown;
} = {}) {
  const query = parsePlayerQuery(rawQuery),
    cursor = parsePlayerCursor(rawCursor, query, untouched, progress);
  return toPlayerList(
    await repository.listPlayerGroups({
      query,
      cursor,
      untouched,
      progress,
      rows,
    }),
  );
}
export async function getPlayer(rawId: unknown) {
  const id = parsePlayerId(rawId),
    data = await repository.findPlayer(id);
  if (data === null) return null;
  const result = toPlayerSummary(data);
  if (result.id !== id)
    throw new ApiError(
      "STORAGE_UNAVAILABLE",
      "The player could not be loaded safely.",
    );
  return result;
}

export async function getPlayerCounts(id: string, progress?: Progress) {
  const data = await repository.playerCounts(parsePlayerId(id), progress);
  if (data === null) return null;
  if (
    typeof data !== "object" ||
    Array.isArray(data) ||
    typeof data.scenarioCount !== "number" ||
    !Number.isSafeInteger(data.scenarioCount) ||
    data.scenarioCount < 0 ||
    typeof data.playlistCount !== "number" ||
    !Number.isSafeInteger(data.playlistCount) ||
    data.playlistCount < 0
  )
    throw new ApiError(
      "STORAGE_UNAVAILABLE",
      "The player counts could not be loaded safely.",
    );
  return {
    scenarioCount: data.scenarioCount,
    playlistCount: data.playlistCount,
  };
}
