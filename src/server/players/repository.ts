import type { Progress } from "@/contracts/progress";
import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { databaseError } from "@/server/http";
export async function listPlayerGroups({
  query,
  rows,
  untouched,
  progress,
  cursor,
}: {
  query: string;
  rows?: boolean;
  untouched?: boolean;
  progress?: Progress;
  cursor: string | null;
}) {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("list_library_players", {
    p_query: query,
    ...(rows ? { p_rows: true } : {}),
    ...(cursor ? { p_cursor: cursor } : {}),
    ...(progress ? { p_progress: progress } : {}),
    ...(untouched ? { p_untouched: true } : {}),
    p_limit: 12,
  });
  if (error) databaseError(error);
  return data;
}
export async function findPlayer(id: string) {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("get_library_player", {
    p_player_id: id,
  });
  if (error) databaseError(error);
  return data;
}

export async function playerCounts(id: string, progress?: Progress) {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("get_library_player_counts", {
    p_player_id: id,
    ...(progress && { p_progress: progress }),
  });
  if (error) databaseError(error);
  return data;
}
