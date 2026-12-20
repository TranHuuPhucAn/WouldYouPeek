import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";
import { createLocalTestClient, getLocalTestConfig } from "./helpers/local-supabase";
import { fixtureSql, sqlLiteral } from "./helpers/database";

function prepare(action: string, input?: unknown) {
  return execFileSync(process.execPath, [
    "--import", "tsx", "scripts/ticket-review/prepare.ts", action, "auth-verification",
  ], { encoding: "utf8", input: JSON.stringify(input) });
}

it("opens only the current verification delivery and expires registrations on reset", async () => {
  const { appOrigin } = getLocalTestConfig();
  const { actors } = JSON.parse(prepare("apply"));
  const destination = "/library/bind-clove-smoke-contest";
  const callback = new URL("/auth/confirm", appOrigin);
  callback.searchParams.set("next", destination);
  const options = { emailRedirectTo: callback.href };
  const { auth } = createLocalTestClient();
  const { email } = actors.scenario;
  const open = (email: string) => new URL(prepare("mail", { email, destination }));
  try {
    const signup = await auth.signUp({ ...actors.scenario, options });
    expect(signup.error).toBeNull();
    const old = open(email);
    await new Promise(resolve => setTimeout(resolve, 1100));
    for (const recipient of [email, actors.resend.email]) {
      const result = await auth.resend({ type: "signup", email: recipient, options });
      expect(result.error).toBeNull();
      const fresh = open(recipient);
      expect(fresh.href !== old.href).toBe(true);
      const verification = await auth.verifyOtp({
        type: "signup", token_hash: fresh.searchParams.get("token_hash")!,
      });
      expect(verification.error).toBeNull();
      const id = sqlLiteral(verification.data.user!.id);
      expect(fixtureSql(`select
        (select count(*) from public.training_sessions where user_id=${id}),
        (select count(*) from public.attempts where user_id=${id})`)).toBe("0|0");
      await auth.signOut();
    }
    expect((await auth.signUp({ ...actors.playlist, options })).error).toBeNull();
  } finally {
    prepare("reset");
  }
  expect(() => open(actors.playlist.email)).toThrow();
}, 60_000);
