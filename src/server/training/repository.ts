import "server-only";
import { setReplacementHeaders } from "@/server/training/replacement";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { databaseError } from "@/server/http";
import type {
  AnswerSessionRequest,
  AdvanceSessionRequest,
  EndSessionRequest,
  StartSessionRequest,
} from "@/contracts/session";
export async function startOrResumeSession({
  requestId,
  target,
  expectedPublicationVersion,
  expectedContentVersion,
  replaceSessionId,
  rememberReplacement,
}: StartSessionRequest) {
  const client = await createServerSupabaseClient();
  const rpc =
    target?.kind === "playlist"
      ? client.rpc("start_playlist_training_session", {
          p_request_id: requestId,
          p_playlist_id: target.playlistId,
          p_expected_publication_version: expectedPublicationVersion!,
        })
      : target
        ? client.rpc("start_selected_training_session", {
            p_request_id: requestId,
            p_target: expectedContentVersion
              ? { ...target, expectedContentVersion }
              : target,
          })
        : client.rpc("start_training_session", {
            p_request_id: requestId,
          });
  if (replaceSessionId)
    setReplacementHeaders(rpc, { replaceSessionId, rememberReplacement });
  const { data, error } = await rpc;
  if (error) databaseError(error);
  return data;
}
export async function findSession(sessionId: string) {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("get_training_session", {
    p_session_id: sessionId,
  });
  if (error) databaseError(error);
  return data;
}
export async function listSessions(cursor: string | null, limit: number) {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("list_training_sessions", {
    ...(cursor ? { p_cursor: cursor } : {}),
    p_limit: limit,
  });
  if (error) databaseError(error);
  return data;
}
export async function submitSessionAnswer(
  sessionId: string,
  itemId: string,
  input: AnswerSessionRequest,
) {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("submit_session_answer", {
    p_session_id: sessionId,
    p_item_id: itemId,
    p_option_id: input.optionId,
    p_request_id: input.requestId,
    p_expected_revision: input.expectedRevision,
  });
  if (error) databaseError(error);
  return data;
}
export async function advanceSession(
  sessionId: string,
  input: AdvanceSessionRequest,
) {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("advance_training_session", {
    p_session_id: sessionId,
    p_from_item_id: input.fromItemId,
    p_request_id: input.requestId,
    p_expected_revision: input.expectedRevision,
  });
  if (error) databaseError(error);
  return data;
}

export async function findActiveSessionSummary(scenarioId?: string) {
  const client = await createServerSupabaseClient();
  const { data, error } = scenarioId
    ? await client.rpc("get_active_scenario_session", {
        p_scenario_id: scenarioId,
      })
    : await client.rpc("get_active_training_session");
  if (error) databaseError(error);
  return data;
}
export async function endSession(sessionId: string, input: EndSessionRequest) {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("end_training_session", {
    p_session_id: sessionId,
    p_request_id: input.requestId,
    p_expected_revision: input.expectedRevision,
  });
  if (error) databaseError(error);
  return data;
}
