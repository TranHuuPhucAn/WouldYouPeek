// Executed only in the runner-owned workspace. The browser receives the selected account’s cookies.
import {
  createVerifiedCreator,
  publishScenarioFixture,
  finishSession,
  rpc,
  startSingle,
  validContent,
} from "../../tests/integration/helpers/creator-scenarios";
import {
  fixtureSql,
  sqlLiteral,
} from "../../tests/integration/helpers/database";
import {
  publishPlaylist,
  saveProfile,
  selected,
  startPlaylist,
} from "../../tests/integration/helpers/playlists";
import type {
  SessionMutationResponse,
  SessionSnapshot,
} from "../../src/contracts/session";
import { createServerClient } from "@supabase/ssr";
import { createVerifiedTestUser } from "../../tests/integration/helpers/test-users";
import { getLocalTestConfig } from "../../tests/integration/helpers/local-supabase";

const config = getLocalTestConfig();
const account = process.argv[2];
const user =
  account === "creator"
    ? await createVerifiedCreator()
    : await createVerifiedTestUser();
if (account === "completed-history") {
  await finishSession(user, await startSingle(user, "bind-clove-smoke-contest"));
}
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
async function answer(session: SessionSnapshot) {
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

async function advance(session: SessionSnapshot) {
  return (
    await rpc<SessionMutationResponse>(user.client, "advance_training_session", {
      p_session_id: session.id,
      p_from_item_id: session.items[session.currentIndex!].id,
      p_expected_revision: session.revision,
      p_request_id: crypto.randomUUID(),
    })
  ).session;
}

if (account === "long-history") {
  const creator = await createVerifiedCreator();
  await saveProfile(creator);
  for (const status of ["Completed", "Active"]) {
    for (let index = 1; index <= 8; index++) {
      const scenario = await publishScenarioFixture(creator, {
        ...validContent(),
        title: `${status} decision ${index}`,
      });
      const playlist = await publishPlaylist(
        creator,
        [selected(scenario)],
        `${status} playlist ${index}`,
      );
      const { session } = await startPlaylist(user, playlist);
      if (status === "Completed") await finishSession(user, session);
    }
  }
}

if (account === "playlist-history") {
  const creator = await createVerifiedCreator();
  await saveProfile(creator);
  const selections = [];
  for (const title of [
    "Opening decision",
    "Middle decision",
    "Final decision",
  ]) {
    selections.push(
      selected(
        await publishScenarioFixture(creator, { ...validContent(), title }),
      ),
    );
  }
  const playlist = await publishPlaylist(
    creator,
    selections,
    "History practice",
  );
  const first = await answer((await startPlaylist(user, playlist)).session);
  await advance(first);
}

if (account === "replay-at-capacity") {
  const creator = await createVerifiedCreator();
  await saveProfile(creator, "Replay coach");
  const publish = (title: string) =>
    publishScenarioFixture(creator, { ...validContent(), title });
  const standalone = await publish("Standalone replay");
  await finishSession(user, await startSingle(user, standalone.id));
  const active = await answer(await startSingle(user, standalone.id));
  const playlist = await publishPlaylist(
    creator,
    [
      selected(await publish("Earlier decision")),
      selected(await publish("Current decision")),
    ],
    "Playlist replay",
  );
  const first = await answer((await startPlaylist(user, playlist)).session);
  await answer(await advance(first));
  fixtureSql(`update public.training_sessions set created_at = created_at - interval '7 days'
    where id in (${sqlLiteral(active.id)}::uuid, ${sqlLiteral(first.id)}::uuid)`);
  for (let index = 1; index <= 48; index++)
    await startSingle(user, (await publish(`Unrelated run ${index}`)).id);
}
if (
  ["scenario-collision", "playlist-transfer", "playlist-race"].includes(account)
) {
  const creator = await createVerifiedCreator();
  await saveProfile(creator, "Decision coach");
  const publish = (title: string) =>
    publishScenarioFixture(creator, { ...validContent(), title });
  const shared = await publish("Shared decision");
  for (const name of ["North", "South"]) {
    const first = await publish(name + " opening");
    const playlist = await publishPlaylist(
      creator,
      [selected(first), selected(shared)],
      name + " Playlist",
    );
    const opening = await answer((await startPlaylist(user, playlist)).session);
    if (account === "playlist-transfer" && name === "North") {
      await answer(await advance(opening));
    }
  }
  if (account === "scenario-collision")
    await answer(await startSingle(user, shared.id));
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
