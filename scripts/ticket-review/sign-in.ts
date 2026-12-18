// Executed only in the runner-owned workspace. The browser receives the selected account’s cookies.
import {
  createVerifiedCreator,
  publishScenarioFixture,
  finishSession,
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
import { browserState, answer, advance } from "./player";
import { createVerifiedTestUser } from "../../tests/integration/helpers/test-users";

const account = process.argv[2];
const user =
  account === "creator"
    ? await createVerifiedCreator()
    : await createVerifiedTestUser();
if (account === "completed-history") {
  await finishSession(
    user,
    await startSingle(user, "bind-clove-smoke-contest"),
  );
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
  const first = await answer(
    user,
    (await startPlaylist(user, playlist)).session,
  );
  await advance(user, first);
}

if (account === "replay-at-capacity") {
  const creator = await createVerifiedCreator();
  await saveProfile(creator, "Replay coach");
  const publish = (title: string) =>
    publishScenarioFixture(creator, { ...validContent(), title });
  const standalone = await publish("Standalone replay");
  await finishSession(user, await startSingle(user, standalone.id));
  const active = await answer(user, await startSingle(user, standalone.id));
  const playlist = await publishPlaylist(
    creator,
    [
      selected(await publish("Earlier decision")),
      selected(await publish("Current decision")),
    ],
    "Playlist replay",
  );
  const first = await answer(
    user,
    (await startPlaylist(user, playlist)).session,
  );
  await answer(user, await advance(user, first));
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
    const opening = await answer(
      user,
      (await startPlaylist(user, playlist)).session,
    );
    if (account === "playlist-transfer" && name === "North") {
      await answer(user, await advance(user, opening));
    }
  }
  if (account === "scenario-collision")
    await answer(user, await startSingle(user, shared.id));
}
process.stdout.write(JSON.stringify(await browserState(user)));
