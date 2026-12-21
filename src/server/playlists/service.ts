import type { Progress } from "@/contracts/progress";
import "server-only";
import * as repository from "./repository";
import { parsePlaylistId, parsePlaylistFilters } from "./validation";
import { toLibraryPlaylists, toPlaylistDetail } from "./projections";
import { ApiError } from "@/server/http";
export async function listPublishedPlaylists({
  query,
  playerId,
  cursor,
  untouched,
  progress,
  limit,
}: {
  query?: string | null;
  playerId?: string | null;
  cursor?: string | null;
  untouched?: boolean;
  progress?: Progress;
  limit?: number;
} = {}) {
  const filters = parsePlaylistFilters(
    query,
    playerId,
    cursor,
    untouched,
    progress,
  );
  return toLibraryPlaylists(
    await repository.listPublishedPlaylists(
      filters.query,
      filters.playerId,
      filters.cursor,
      untouched,
      progress,
      limit,
    ),
  );
}
export async function getPublishedPlaylist(rawId: string) {
  const id = parsePlaylistId(rawId);
  const value = await repository.getPublishedPlaylist(id);
  if (value === null)
    throw new ApiError(
      "PLAYLIST_UNAVAILABLE",
      "This playlist is not available.",
    );
  return toPlaylistDetail(value, id);
}
