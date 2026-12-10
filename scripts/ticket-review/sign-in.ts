// Executed only in the runner-owned workspace. The browser receives learner cookies.
import {
  createVerifiedCreator,
  publishScenarioFixture,
  startSingle,
  validContent,
} from "../../tests/integration/helpers/creator-scenarios";
import {
  fixtureSql,
  sqlLiteral,
} from "../../tests/integration/helpers/database";
import { createServerClient } from "@supabase/ssr";
import { createVerifiedTestUser } from "../../tests/integration/helpers/test-users";
import { getLocalTestConfig } from "../../tests/integration/helpers/local-supabase";

const config = getLocalTestConfig();
const user = await createVerifiedTestUser();
const account = process.argv[2];
if (
  ["at-capacity", "other-at-capacity", "retry-at-capacity"].includes(account)
) {
  const creator = await createVerifiedCreator();
  for (let index = 0; index < 50; index++) {
    const scenario = await publishScenarioFixture(creator, {
      ...validContent(),
      title: `Capacity ${account} run ${index + 1}`,
    });
    await startSingle(user, scenario.id);
  }
  if (account === "retry-at-capacity") {
    // Fail after the replacement, then lose the acknowledgment of the next
    // committed start. Sequence increments survive the intentional rollback.
    fixtureSql(`
      create sequence private.review_opt_out_attempt;
      grant usage on sequence private.review_opt_out_attempt to wyp_rpc;
      create function private.review_opt_out_response() returns trigger
      language plpgsql set search_path = '' as $$
      begin
        case nextval('private.review_opt_out_attempt')
          when 1 then raise exception 'Simulated start failure';
          when 2 then perform set_config('response.status', '503', true);
          else null;
        end case;
        return new;
      end $$;
      create trigger review_opt_out_response after insert on public.training_sessions
        for each row when (new.user_id = ${sqlLiteral(user.id)}::uuid
          and current_setting('request.headers', true)::jsonb ->> 'x-remember-replacement' = 'true')
        execute function private.review_opt_out_response();
    `);
  }
}
const cookies = new Map<string, string>();
const client = createServerClient(config.url, config.publishableKey, {
  cookies: {
    getAll: () => [],
    setAll: (values) => {
      for (const { name, value } of values) cookies.set(name, value);
    },
  },
});
const { error } = await client.auth.signInWithPassword({
  email: user.email,
  password: user.password,
});
if (error || !cookies.size)
  throw new Error("Could not sign in the disposable reviewer account.");
process.stdout.write(
  JSON.stringify({
    origins: [],
    cookies: [...cookies].map(([name, value]) => ({
      name,
      value,
      domain: "localhost",
      path: "/",
      expires: -1,
      httpOnly: false,
      secure: false,
      sameSite: "Lax",
    })),
  }),
);
