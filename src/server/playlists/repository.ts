import type { Progress } from "@/contracts/progress";
import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { databaseError } from "@/server/http";
export async function listPublishedPlaylists(
  query: string,
  playerId: string | null,
  cursor: string | null,
  untouched?: boolean,
  progress?: Progress,
  limit = 20,
) {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("list_library_playlists", {
    p_query: query,
    ...(playerId ? { p_player_id: playerId } : {}),
    ...(cursor ? { p_cursor: cursor } : {}),
    ...(progress ? { p_progress: progress } : {}),
    ...(untouched ? { p_untouched: true } : {}),
    p_limit: limit,
  });
  if (error) databaseError(error);
  return data;
}
export async function getPublishedPlaylist(id: string) {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("get_library_playlist", {
    p_playlist_id: id,
  });
  if (error) databaseError(error);
  return data;
}
