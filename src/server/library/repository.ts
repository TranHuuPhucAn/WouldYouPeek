import type { Progress } from "@/contracts/progress";
import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { databaseError } from "@/server/http";
export async function listPublishedScenarios({
  playerId,
  untouched,
  progress,
  query,
  cursor,
}: {
  playerId: string | null;
  untouched?: boolean;
  progress?: Progress;
  query?: string;
  cursor: string | null;
}) {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("list_library_previews", {
    ...(cursor ? { p_cursor: cursor } : {}),
    ...(query ? { p_query: query } : {}),
    ...(progress ? { p_progress: progress } : {}),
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

export async function listActiveScenarios() {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("list_active_scenarios");
  if (error) databaseError(error);
  return data;
}
