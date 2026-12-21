"use server";

import { revalidatePath } from "next/cache";
import { requireVerifiedUser } from "@/server/auth/guards";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { usesAutomaticReplacement } from "@/server/account/service";

export async function retryWarnings(viewerId: string) {
  const viewer = await requireVerifiedUser();
  if (viewer.id !== viewerId) return null;
  return usesAutomaticReplacement(viewer.id);
}

export async function restoreWarnings(viewerId: string) {
  const viewer = await requireVerifiedUser();
  if (viewer.id !== viewerId)
    return "Your account changed. Refresh and try again.";
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("restore_capacity_warnings");
  if (error || !data) return "Warnings couldn’t be restored. Please try again.";
  revalidatePath("/account");
  return null;
}
