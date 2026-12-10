"use server";

import { revalidatePath } from "next/cache";
import { requireVerifiedUser } from "@/server/auth/guards";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { toSessionSnapshot } from "@/server/training/projections";
import { isUuid } from "@/lib/validation";
import { isScenarioId } from "@/lib/scenario-id";
import type {
  ReplayConfirmation,
  ReplayItem,
  ReplayResult,
} from "@/contracts/library";

export async function replayItem(
  viewerId: string,
  kind: ReplayItem["kind"],
  id: string,
  requestId: string,
  confirmation?: ReplayConfirmation,
): Promise<ReplayResult> {
  const viewer = await requireVerifiedUser();
  if (
    viewer.id !== viewerId ||
    !(kind === "playlist"
      ? isUuid(id)
      : kind === "scenario" && isScenarioId(id)) ||
    !isUuid(requestId) ||
    (confirmation !== undefined &&
      (!confirmation ||
        !isUuid(confirmation.id) ||
        !Number.isSafeInteger(confirmation.revision) ||
        confirmation.revision < 0))
  )
    return { error: "Refresh the Library before replaying." };
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("replay_library_item", {
    p_request_id: requestId,
    p_kind: kind,
    p_id: id,
    ...(confirmation && {
      p_active_id: confirmation.id,
      p_revision: confirmation.revision,
    }),
  });
  if (error?.message === "SESSION_LIMIT_REACHED")
    return {
      error:
        "You have 50 unfinished sessions. Resume or finish one from History.",
    };
  if (error?.message === "PLAYLIST_CHANGED")
    return {
      error:
        "The playlist changed. Select Replay again to start its current version.",
    };
  if (
    error &&
    ["SCENARIO_UNAVAILABLE", "PLAYLIST_UNAVAILABLE"].includes(error.message)
  )
    return { error: `This ${kind} is no longer available to replay.` };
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
