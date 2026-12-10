// Executed only in the runner-owned workspace. The browser receives learner cookies.
import { createServerClient } from "@supabase/ssr";
import { createVerifiedTestUser } from "../../tests/integration/helpers/test-users";
import { getLocalTestConfig } from "../../tests/integration/helpers/local-supabase";

const config = getLocalTestConfig();
const user = await createVerifiedTestUser();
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
