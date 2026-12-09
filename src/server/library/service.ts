import "server-only";
import type { ReplayCardItem, ReplayItem } from "@/contracts/library";
import { ApiError } from "@/server/http";
import { getPublishedPlaylist } from "@/server/playlists/service";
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

export async function getReplayItems(): Promise<ReplayCardItem[]> {
  const data = await repository.listReplayItems();
  if (!Array.isArray(data))
    throw new ApiError(
      "STORAGE_UNAVAILABLE",
      "Replay items could not be loaded.",
    );
  const entries = data.map((row): ReplayItem => {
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
    return { kind: row.kind, id: row.id, title: row.title };
  });

  const cards: ReplayCardItem[] = [];
  // Replay is unpaginated. Limit concurrent catalogue reads without changing its order.
  const batchSize = 12;
  for (let start = 0; start < entries.length; start += batchSize) {
    const batch = await Promise.all(
      entries.slice(start, start + batchSize).map(getReplayCard),
    );
    cards.push(...batch.filter((card) => card !== null));
  }
  return cards;
}

async function getReplayCard({
  kind,
  id,
}: ReplayItem): Promise<ReplayCardItem | null> {
  try {
    if (kind === "scenario")
      return { kind, scenario: await getLibraryScenario(id) };
    const { items: _items, ...playlist } = await getPublishedPlaylist(id);
    return { kind, playlist };
  } catch (error) {
    // An item can be withdrawn between the replay list and its catalogue read.
    if (
      error instanceof ApiError &&
      (error.code === "SCENARIO_UNAVAILABLE" ||
        error.code === "PLAYLIST_UNAVAILABLE")
    )
      return null;
    throw error;
  }
}
