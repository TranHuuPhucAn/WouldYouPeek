import type {
  SessionMutationResponse,
  SessionSnapshot,
} from "../../src/contracts/session";
import { createServerClient } from "@supabase/ssr";
import type { TestUser } from "../../tests/integration/helpers/test-users";
import { rpc } from "../../tests/integration/helpers/creator-scenarios";
import { getLocalTestConfig } from "../../tests/integration/helpers/local-supabase";

export async function answer(user: TestUser, session: SessionSnapshot) {
  const item = session.items[session.currentIndex!];
  return (
    await rpc<SessionMutationResponse>(user.client, "submit_session_answer", {
      p_request_id: crypto.randomUUID(),
      p_expected_revision: session.revision,
      p_session_id: session.id,
      p_item_id: item.id,
      p_option_id: item.challenge.options[0].id,
    })
  ).session;
}

export async function advance(user: TestUser, session: SessionSnapshot) {
  return (
    await rpc<SessionMutationResponse>(
      user.client,
      "advance_training_session",
      {
        p_session_id: session.id,
        p_from_item_id: session.items[session.currentIndex!].id,
        p_expected_revision: session.revision,
        p_request_id: crypto.randomUUID(),
      },
    )
  ).session;
}

export async function browserState(user: Pick<TestUser, "id" | "email" | "password">) {
  const config = getLocalTestConfig();
  const cookies = new Map<string, string>();
  const client = createServerClient(config.url, config.publishableKey, {
    cookies: {
      getAll: () => [],
      setAll: (values) => {
        for (const { name, value } of values) cookies.set(name, value);
      },
    },
  });
  const { data, error } = await client.auth.signInWithPassword({
    email: user.email,
    password: user.password,
  });
  if (error || data.user.id !== user.id || !cookies.size)
    throw new Error("Could not sign in the disposable reviewer account.");
  return {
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
  };
}
