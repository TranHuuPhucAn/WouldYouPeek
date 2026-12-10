"use server";

import { refresh } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { requireVerifiedUser } from "@/server/auth/guards";
import { databaseError } from "@/server/http";
import { parseUuid } from "@/server/training/validation";

export async function recordSessionResume(
  sessionId: string,
  requestId: string,
  revision: number,
) {
  await requireVerifiedUser();
  const client = await createServerSupabaseClient();
  const { data: recorded, error } = await client.rpc("record_session_resume", {
    p_session_id: parseUuid(sessionId),
    p_request_id: parseUuid(requestId),
    p_expected_revision: revision,
  });
  if (error) databaseError(error);
  if (recorded) refresh();
}
