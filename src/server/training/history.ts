import "server-only";
import { toScenarioHistory } from "./projections";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { databaseError } from "@/server/http";

export async function getScenarioHistory() {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("get_scenario_history");
  if (error) databaseError(error);
  return toScenarioHistory(data);
}
