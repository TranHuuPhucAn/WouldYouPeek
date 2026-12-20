import { createLocalTestClient, getLocalTestConfig, readEmailLink } from "../../tests/integration/helpers/local-supabase";
import { fixtureSql, sqlLiteral } from "../../tests/integration/helpers/database";
import { verificationStarts } from "./fixtures.mjs";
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
  return { scenario, playlist, resend, ...await mailExamples(tag, "signup") };
}

export async function mailExamples(tag: Record<string, string>, type: "signup" | "recovery") {
  const recovery = type === "recovery";
  const destination = recovery ? "/reset-password" : verificationStarts.scenario;
  const callback = new URL("/auth/confirm", getLocalTestConfig().appOrigin);
  callback.searchParams.set("next", destination);
  async function prepare(expire: boolean) {
    const credentials = newTestCredentials();
    const { data, error } = await createLocalTestClient("admin").auth.admin.createUser({
      ...credentials, email_confirm: recovery, app_metadata: tag,
    });
    if (error || !data.user) throw Error("Could not reserve email example.");
    const { auth } = createLocalTestClient();
    const { email } = credentials;
    const sent = recovery
      ? await auth.resetPasswordForEmail(email)
      : await auth.resend({ type: "signup", email, options: { emailRedirectTo: callback.href } });
    if (sent.error) throw Error("Could not deliver email example.");
    const link = await readEmailLink(email, type, destination);
    const token_hash = link.searchParams.get("token_hash")!;
    if (expire) {
      // Preserve the delivered token. Advance its age beyond local Auth's one-hour TTL.
      const column = recovery ? "recovery" : "confirmation";
      const aged = fixtureSql(`update auth.users set ${column}_sent_at=now()-interval '2 hours'
        where id=${sqlLiteral(data.user.id)} and ${column}_token=${sqlLiteral(token_hash)}
        returning id`);
      if (aged !== data.user.id) throw Error("Could not age email example.");
    } else {
      const verified = await auth.verifyOtp({ type, token_hash });
      if (!verified.data.session || verified.data.user?.id !== data.user.id ||
          (await auth.signOut()).error) throw Error("Could not consume email example.");
    }
    return { ...credentials, example: link.href, replacement: newTestCredentials().password };
  }
  return { expired: await prepare(true), consumed: await prepare(false) };
}
