import { createLocalTestClient } from "../../tests/integration/helpers/local-supabase";
import { newTestCredentials } from "../../tests/integration/helpers/test-users";

export async function verificationActors(tag: Record<string, string>) {
  const scenario = newTestCredentials();
  const playlist = newTestCredentials();
  const resend = newTestCredentials();
  // Reserve the two browser registrations under this attempt before exposing
  // their handles. Only the resend address already exists in Auth.
  const { error } = await createLocalTestClient("admin").auth.admin.createUser({
    ...resend,
    email_confirm: false,
    app_metadata: {
      ...tag,
      registrations: [scenario.email, playlist.email],
    },
  });
  if (error) throw Error("Could not prepare verification.");
  return { scenario, playlist, resend };
}
