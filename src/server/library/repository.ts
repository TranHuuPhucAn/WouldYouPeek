import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { databaseError } from "@/server/http";
export async function listPublishedScenarios({
  playerId,
  untouched,
  cursor,
}: {
  playerId: string | null;
  untouched?: boolean;
  cursor: string | null;
}) {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("list_library_previews", {
    ...(cursor ? { p_cursor: cursor } : {}),
    ...(untouched ? { p_untouched: true } : {}),
    p_limit: 20,
    ...(playerId ? { p_player_id: playerId } : {}),
  });
  if (error) databaseError(error);
  return data;
}
export async function findPublishedScenario(id: string) {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("get_library_preview", {
    p_scenario_id: id,
  });
  if (error) databaseError(error);
  return data;
}

export async function listReplayItems() {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("list_replay_items");
  if (error) databaseError(error);
  return data;
}

export async function listActivePlaylistScenarios() {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("list_active_playlist_scenarios");
  if (error) databaseError(error);
  return data;
}
