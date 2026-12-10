// Executed only in the runner-owned workspace. The browser receives learner cookies.
import { randomUUID } from "node:crypto";
import { fixtureSql } from "../../tests/integration/helpers/database";
import { createServerClient } from "@supabase/ssr";
import { createVerifiedTestUser } from "../../tests/integration/helpers/test-users";
import { getLocalTestConfig } from "../../tests/integration/helpers/local-supabase";

const config = getLocalTestConfig();
const user = await createVerifiedTestUser();
// The HTTP suite publishes these distinguishable Scenarios in the disposable catalogue.
if (["at-capacity", "other-at-capacity"].includes(process.argv[2])) {
  const ids = fixtureSql(`select id from public.scenarios
    where is_published and title ~ '^Slot decision [0-9]+$'
    order by substring(title from '[0-9]+$')::int limit 50`).split("\n");
  if (ids.length !== 50) throw new Error("Capacity review needs 50 published Scenarios.");
  for (const scenarioId of ids) {
    const { error } = await user.client.rpc("start_selected_training_session", {
      p_request_id: randomUUID(),
      p_target: { kind: "scenario", scenarioId },
    });
    if (error) throw new Error("Could not prepare the capacity review account.");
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
