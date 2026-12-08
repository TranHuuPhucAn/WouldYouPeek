"use server";

import { revalidatePath } from "next/cache";
import { requireVerifiedUser } from "@/server/auth/guards";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { toSessionSnapshot } from "@/server/training/projections";
import { isUuid } from "@/lib/validation";
import { isScenarioId } from "@/lib/scenario-id";
import type { ReplayConfirmation, ReplayResult } from "@/contracts/library";

export async function replayScenario(
  viewerId: string,
  scenarioId: string,
  requestId: string,
  confirmation?: ReplayConfirmation,
): Promise<ReplayResult> {
  const viewer = await requireVerifiedUser();
  if (
    viewer.id !== viewerId ||
    !isScenarioId(scenarioId) ||
    !isUuid(requestId) ||
    (confirmation !== undefined &&
      (!confirmation ||
        !isUuid(confirmation.id) ||
        !Number.isSafeInteger(confirmation.revision) ||
        confirmation.revision < 0))
  )
    return { error: "Refresh the Library before replaying." };
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("replay_answered_scenario", {
    p_request_id: requestId,
    p_scenario_id: scenarioId,
    ...(confirmation && {
      p_active_id: confirmation.id,
      p_revision: confirmation.revision,
    }),
  });
  if (error?.message === "SCENARIO_UNAVAILABLE")
    return { error: "This scenario is no longer available to replay." };
  if (!error && data && typeof data === "object" && "items" in data) {
    const snapshot = toSessionSnapshot(data);
    revalidatePath("/library");
    revalidatePath("/history");
    return { sessionId: snapshot.id };
  }
  if (
    !error &&
    data &&
    typeof data === "object" &&
    !Array.isArray(data) &&
    isUuid(data.id) &&
    typeof data.title === "string" &&
    typeof data.revision === "number" &&
    typeof data.fullyAnswered === "boolean"
  )
    return {
      active: {
        id: data.id,
        title: data.title,
        revision: data.revision,
        fullyAnswered: data.fullyAnswered,
      },
    };
  throw new Error("The replay could not be confirmed.");
}
