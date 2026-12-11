import type { ReplayItem } from "@/contracts/library";
import "server-only";
import { isScenarioId } from "@/lib/scenario-id";
import { ApiError } from "@/server/http";
import { parseLibraryFilters, parseLibraryScenarioId } from "./validation";
import { toLibraryList, toLibraryPreview } from "./projections";
import * as repository from "./repository";
export async function getLibrary(
  filters: { untouched?: boolean; playerId?: unknown; cursor?: unknown } = {},
) {
  return toLibraryList(
    await repository.listPublishedScenarios({
      ...parseLibraryFilters(filters),
      untouched: filters.untouched,
    }),
  );
}
export async function getLibraryScenario(rawId: string) {
  const id = parseLibraryScenarioId(rawId),
    data = await repository.findPublishedScenario(id);
  if (data === null)
    throw new ApiError(
      "SCENARIO_UNAVAILABLE",
      "This scenario is not available.",
    );
  const result = toLibraryPreview(data);
  if (result.id !== id)
    throw new ApiError(
      "STORAGE_UNAVAILABLE",
      "The scenario could not be loaded safely.",
    );
  return result;
}

export async function getReplayItems(): Promise<ReplayItem[]> {
  const data = await repository.listReplayItems();
  if (!Array.isArray(data))
    throw new ApiError(
      "STORAGE_UNAVAILABLE",
      "Replay items could not be loaded.",
    );
  return data.map((row) => {
    if (
      !row ||
      typeof row !== "object" ||
      Array.isArray(row) ||
      (row.kind !== "playlist" && row.kind !== "scenario") ||
      typeof row.id !== "string" ||
      typeof row.title !== "string"
    )
      throw new ApiError(
        "STORAGE_UNAVAILABLE",
        "Replay items could not be loaded.",
      );
    const active = row.active;
    if (
      active !== undefined &&
      (!active ||
        typeof active !== "object" ||
        Array.isArray(active) ||
        typeof active.id !== "string" ||
        typeof active.revision !== "number")
    )
      throw new ApiError(
        "STORAGE_UNAVAILABLE",
        "Replay items could not be loaded.",
      );
    return {
      kind: row.kind,
      id: row.id,
      title: row.title,
      ...(active && {
        active: {
          id: active.id as string,
          revision: active.revision as number,
        },
      }),
    };
  });
}

export async function getActivePlaylistScenarios() {
  const rows = await repository.listActivePlaylistScenarios();
  const invalid = () =>
    new ApiError(
      "STORAGE_UNAVAILABLE",
      "Current Playlist Scenarios could not be loaded.",
    );
  if (!Array.isArray(rows)) throw invalid();
  return rows.map((row) => {
    if (
      !row ||
      typeof row !== "object" ||
      Array.isArray(row) ||
      !isScenarioId(row.id) ||
      typeof row.title !== "string"
    )
      throw invalid();
    return { id: row.id, title: row.title };
  });
}
