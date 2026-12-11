"use server";

import { requireVerifiedUser } from "@/server/auth/guards";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/validation";

export async function resolveScenario(
  viewerId: string,
  sessionId: string,
  revision: number,
  owner: { id: string; revision: number } | null,
  action: "resume" | "restart" | "continue",
) {
  const viewer = await requireVerifiedUser();
  if (
    viewer.id !== viewerId ||
    !isUuid(sessionId) ||
    !Number.isSafeInteger(revision)
  )
    return null;
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("resolve_active_scenario", {
    p_session_id: sessionId,
    p_revision: revision,
    p_owner: owner,
    p_action: action,
  });
  if (error?.message === "SESSION_CONFLICT") return null;
  if (error || !isUuid(data))
    throw new Error("Could not confirm this session.");
  return data;
}
