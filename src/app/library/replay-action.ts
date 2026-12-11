"use server";

import type { ReplacementConfirmation } from "@/contracts/session";
import { revalidatePath } from "next/cache";
import { requireVerifiedUser } from "@/server/auth/guards";
import { setReplacementHeaders } from "@/server/training/replacement";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { toSessionSnapshot } from "@/server/training/projections";
import { SESSION_LIMIT_MESSAGE } from "@/contracts/session";
import { safeErrorDetails } from "@/server/http";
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
  replacement?: ReplacementConfirmation,
): Promise<ReplayResult> {
  const viewer = await requireVerifiedUser();
  if (
    viewer.id !== viewerId ||
    (replacement !== undefined &&
      (!replacement ||
        !isUuid(replacement.replaceSessionId) ||
        (replacement.rememberReplacement !== undefined &&
          typeof replacement.rememberReplacement !== "boolean"))) ||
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
  const rpc = client.rpc("replay_library_item", {
    p_request_id: requestId,
    p_kind: kind,
    p_id: id,
    ...(confirmation && {
      p_active_id: confirmation.id,
      p_revision: confirmation.revision,
    }),
  });
  if (replacement) setReplacementHeaders(rpc, replacement);
  const { data, error } = await rpc;
  if (error?.message === "SESSION_LIMIT_REACHED") {
    let details;
    try {
      details = safeErrorDetails(error.message, JSON.parse(error.details));
    } catch {
      /* Use the capacity message if diagnostics are unavailable. */
    }
    return details && "activeSession" in details
      ? { oldest: details.activeSession }
      : { error: SESSION_LIMIT_MESSAGE };
  }
  if (error?.message === "SESSION_CONFLICT")
    return {
      error: "Your session changed. Reload to see your current progress.",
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
