import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";
import { createLocalTestClient, getLocalTestConfig } from "./helpers/local-supabase";
import { fixtureSql, sqlLiteral } from "./helpers/database";

function prepare(action: string, input?: unknown, fixture = "auth-verification") {
  return execFileSync(process.execPath, [
    "--import", "tsx", "scripts/ticket-review/prepare.ts", action, fixture,
  ], { encoding: "utf8", input: JSON.stringify(input) });
}

for (const type of ["signup", "recovery"] as const) {
  const signup = type === "signup";
  const fixture = signup ? "auth-verification" : "auth-recovery";
  const column = signup ? "confirmation" : "recovery";
  it(`${type} ages an outstanding delivery separately from consuming another`, async () => {
    const { actors } = JSON.parse(prepare("apply", undefined, fixture));
    try {
      for (const role of ["expired", "consumed"]) {
        const { email, example } = actors[role];
        const token_hash = new URL(example).searchParams.get("token_hash")!;
        const owner = `select id from auth.users where email=${sqlLiteral(email)}`;
        const precondition = role === "expired"
          ? `${column}_token=${sqlLiteral(token_hash)} and ${column}_sent_at < now()-interval '1 hour' and last_sign_in_at is null`
          : `coalesce(${column}_token,'')='' and last_sign_in_at is not null`;
        expect(fixtureSql(`select count(*) from auth.users where id in (${owner}) and ${precondition}`)).toBe("1");
        const { auth } = createLocalTestClient();
        const result = await auth.verifyOtp({ type, token_hash });
        expect(result.error?.code).toBe("otp_expired");
        expect(result.data.session === null).toBe(true);
        expect(fixtureSql(`select
          (select count(*) from public.training_sessions where user_id in (${owner})),
          (select count(*) from public.attempts where user_id in (${owner}))`)).toBe("0|0");
      }
    } finally {
      prepare("reset", undefined, fixture);
    }
  }, 60_000);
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
