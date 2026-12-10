"use server";

import { refresh } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { requireVerifiedUser } from "@/server/auth/guards";
import { databaseError } from "@/server/http";
import { parseUuid } from "@/server/training/validation";

export async function recordSessionResume(sessionId: string) {
  await requireVerifiedUser();
  const client = await createServerSupabaseClient();
  const { data: recorded, error } = await client.rpc("record_session_resume", {
    p_session_id: parseUuid(sessionId),
  });
  if (error) databaseError(error);
  if (recorded) refresh();
}
