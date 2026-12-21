// Private worker stdout goes to the launcher, never directly to the reviewer.
import { readFileSync } from "node:fs";
import { assertDisposableTarget } from "../local-target.mjs";
import starter from "../../supabase/fixtures/curated-playlist.json";
import { fixtureCommand } from "./fixtures.mjs";
import { mailExamples, verificationActors } from "./verification";
import { readEmailLink } from "../../tests/integration/helpers/local-supabase";
import { creatorPreviews, resetPreviews } from "./creator-preview";
import { answer, advance, browserState } from "./player";
import {
  fixtureSql,
  sqlLiteral,
} from "../../tests/integration/helpers/database";
import {
  createVerifiedTestUser,
  newTestCredentials,
  type TestUser,
} from "../../tests/integration/helpers/test-users";
import {
  createVerifiedCreator,
  publishScenarioFixture,
  startSingle,
  validContent,
} from "../../tests/integration/helpers/creator-scenarios";
import { startPlaylist } from "../../tests/integration/helpers/playlists";
import { createOperator } from "../../tests/integration/helpers/moderation";
import { operatorReports } from "./operator-reports";
import { creatorCatalogue } from "./creator-catalogue";
import { datedHistory } from "./dated-history";
import { playlistEditor } from "./playlist-editor";

async function capacity(user: TestUser) {
  // The final review still occupies one slot. Leave the smoke preview untouched.
  const oldest = await answer(
    user,
    await startSingle(user, "bind-clove-utility-window"),
  );
  // Published content can be pinned by other players. Reuse it across retries.
  const { runId } = assertDisposableTarget();
  const existing = fixtureSql(`select s.id from public.scenarios s
    join auth.users u on u.id = s.creator_id
    where s.is_published and u.raw_app_meta_data->>'review_capacity_creator' = ${sqlLiteral(runId)}
    order by s.title limit 49`);
  const ids = existing ? existing.split("\n") : [];
  if (ids.length < 49) {
    const creator = await createVerifiedCreator({
      review_capacity_creator: runId,
    });
    while (ids.length < 49) {
      const scenario = await publishScenarioFixture(creator, {
        ...validContent(),
        title: `Review capacity run ${ids.length + 1}`,
      });
      ids.push(scenario.id);
    }
  }
  for (const id of ids) await startSingle(user, id);
  return {
    oldest: {
      id: oldest.id,
      title: oldest.title,
      createdAt: oldest.createdAt,
      savedChoices: oldest.items.filter((item) => item.answer).length,
    },
  };
}

async function progress(user: TestUser, name: string) {
  if (name === "unverified") {
    // Revoke confirmation after normal sign-in. Auth's trigger also updates the profile.
    const id = fixtureSql(`update auth.users set email_confirmed_at = null
      where id = ${sqlLiteral(user.id)} returning id`);
    if (id !== user.id) throw Error("Could not revoke confirmation.");
    return {};
  }
  if (name === "capacity") return capacity(user);
  if (name !== "resume" && name !== "conflict")
    throw Error("Unsupported fixture.");
  const { session } = await startPlaylist(user, {
    id: starter.id,
    publication: { currentVersion: starter.publicationVersion },
  });
  const first = await answer(user, session);
  if (name === "resume") await advance(user, first);
  else await answer(user, await startSingle(user, "bind-clove-smoke-contest"));
  return { session: session.id };
}

function credentials({ id, email, password }: TestUser) {
  return { id, email, password };
}

async function prepare() {
  const target = assertDisposableTarget();
  if (process.argv[2] === "timing") {
    const id = readFileSync(0, "utf8");
    const owner = target.runId + "/creator-preview";
    const timing = fixtureSql(`select json_build_object(
        'revision', d.revision,
        'startSeconds', d.content #> '{media,startSeconds}',
        'decisionSeconds', d.content #> '{media,decisionSeconds}',
        'endSeconds', d.content #> '{media,endSeconds}')
      from private.scenario_drafts d
      join public.scenarios s on s.id = d.scenario_id
      join auth.users u on u.id = s.creator_id
      where d.scenario_id = ${sqlLiteral(id)}
        and u.raw_app_meta_data->>'review_fixture' = ${sqlLiteral(owner)}
        and d.content #>> '{source,kind}' is distinct from 'uploaded'`);
    if (!timing) throw Error("No preview timing.");
    process.stdout.write(timing);
    return;
  }
  if (process.argv[2] === "mail") {
    const { email, destination } = JSON.parse(readFileSync(0, "utf8"));
    const recovery = process.argv[3] === "auth-recovery";
    const owner = target.runId + (recovery ? "/auth-recovery" : "/auth-verification");
    // A resend rotates Auth's token. Never fall back to an older delivery,
    // even when the email address and destination are identical.
    const token = recovery ? fixtureSql(`select recovery_token from auth.users
      where email = ${sqlLiteral(email)} and email_confirmed_at is not null
      and raw_app_meta_data->>'review_fixture' = ${sqlLiteral(owner)}`)
      : fixtureSql(`select confirmation_token from auth.users
      where email = ${sqlLiteral(email)} and email_confirmed_at is null
      and exists (select from auth.users u
        where u.raw_app_meta_data->>'review_fixture' = ${sqlLiteral(owner)}
        and (u.email = ${sqlLiteral(email)}
          or u.raw_app_meta_data->'registrations' ? ${sqlLiteral(email)}))`);
    if (!token) throw Error("No pending email.");
    process.stdout.write((await readEmailLink(email, recovery ? "recovery" : "signup", destination, token)).href);
    return;
  }
  if (process.argv[2] === "sign-in") {
    const actor = JSON.parse(readFileSync(0, "utf8"));
    const owner = target.runId + "/" + process.argv[3];
    const id = fixtureSql(`select id from auth.users where id = ${sqlLiteral(actor.id)}
      and raw_app_meta_data->>'review_fixture' = ${sqlLiteral(owner)}`);
    if (!id || id !== actor.id) throw Error("Unknown account.");
    process.stdout.write(JSON.stringify(await browserState(actor)));
    return;
  }
  const { action, name } = fixtureCommand([
    "fixture",
    ...process.argv.slice(2),
  ]);
  if (!name) throw Error("Expected a named fixture.");
  // Auth creates this admin-only tag atomically with the account. Even a crash
  // before login leaves a recoverable owner, independent of browser cookies.
  const owner = target.runId + "/" + name;
  const tag = { review_fixture: owner };
  const owners = `select id from auth.users where raw_app_meta_data->>'review_fixture' = ${sqlLiteral(owner)}`;
  if (name === "auth-verification") {
    // Browser signup cannot set admin metadata. Claim only the two addresses
    // reserved by this fixture, before the usual retire/delete pass.
    fixtureSql(`update auth.users set raw_app_meta_data =
      raw_app_meta_data || jsonb_build_object('review_fixture', ${sqlLiteral(owner)}::text)
      where email in (select jsonb_array_elements_text(raw_app_meta_data->'registrations')
        from auth.users where id in (${owners}))`);
  }
  if (name === "operator-reports") {
    // Even an actor who enabled Creator access and must be retained should
    // leave neither a queue entry nor an active operator grant behind.
    fixtureSql(`begin;
      delete from private.operator_memberships where user_id in (${owners});
      delete from private.scenario_reports where reporter_id in (${owners});
      commit;`);
  }
  // Reviews are immutable, even before publication or after withdrawal.
  // Retire the entire account before touching Storage so historical versions,
  // recording bytes and creator credit stay together until attempt teardown.
  fixtureSql(`update auth.users u
    set raw_app_meta_data = (raw_app_meta_data - 'review_fixture') ||
      jsonb_build_object('retired_review_fixture', raw_app_meta_data->'review_fixture')
    where u.id in (${owners}) and (
      exists (select from public.scenarios s where s.creator_id = u.id and
        (s.first_published_at is not null or exists (
          select from private.scenario_reviews r where r.scenario_id = s.id)))
      or exists (select from public.playlists p where p.creator_id = u.id)
      or exists (select from private.creator_profiles p where p.user_id = u.id)
    )`);
  let user: TestUser;
  let state, details;
  if (name === "operator-reports") {
    // Retired creators keep the publications referenced by unrelated players.
    fixtureSql(`delete from auth.users where id in (${owners})`);
    if (action === "reset") return;
    user = await createVerifiedTestUser({}, tag);
    const creator = await createVerifiedCreator(tag);
    const operator = await createOperator(tag);
    state = await browserState(user);
    details = {
      moderation: await operatorReports(user, creator, operator),
      actors: {
        player: credentials(user),
        creator: credentials(creator),
        operator: credentials(operator),
      },
    };
  } else if (name === "playlist-editor") {
    fixtureSql(`delete from auth.users where id in (${owners})`);
    if (action === "reset") return;
    user = await createVerifiedCreator(tag);
    state = await browserState(user);
    const publisher = await createVerifiedCreator(tag);
    const returning = await createVerifiedTestUser({}, tag);
    details = {
      editor: await playlistEditor(user, publisher, returning),
      actors: {
        creator: credentials(user),
        publisher: credentials(publisher),
        returning: credentials(returning),
        visitor: credentials(await createVerifiedTestUser({}, tag)),
      },
    };
  } else if (name === "creator-catalogue") {
    fixtureSql(`delete from auth.users where id in (${owners})`);
    if (action === "reset") return;
    user = await createVerifiedCreator(tag);
    const empty = await createVerifiedCreator(tag);
    const other = await createVerifiedCreator(tag);
    state = await browserState(user);
    details = {
      ...await creatorCatalogue(user, other),
      actors: {
        creator: credentials(user),
        empty: credentials(empty),
        other: credentials(other),
      },
    };
  } else if (name === "creator-preview") {
    await resetPreviews(owners);
    if (action === "reset") return;
    user = await createVerifiedCreator(tag);
    state = await browserState(user);
    details = {
      drafts: await creatorPreviews(user),
      actors: {
        creator: credentials(user),
        player: credentials(await createVerifiedTestUser({}, tag)),
      },
    };
  } else {
    fixtureSql(`delete from auth.users where id in (${owners})`);
    if (action === "reset") return;
    if (name === "auth-verification") {
      process.stdout.write(JSON.stringify({ actors: await verificationActors(tag) }));
      return;
    }
    user = await createVerifiedTestUser({}, tag);
    if (name === "auth-recovery") {
      const player = { ...credentials(user), replacement: newTestCredentials().password };
      const actors = { player, ...await mailExamples(tag, "recovery") };
      process.stdout.write(JSON.stringify({ player: user.id, actors }));
      return;
    }
    // Sign in before the unverified fixture revokes confirmation.
    state = await browserState(user);
    details = {
      ...(name === "dated-history"
        ? { history: await datedHistory(user, await createVerifiedCreator(tag)) }
        : await progress(user, name)),
      actors: name === "unverified" ? {} : { player: credentials(user) },
    };
  }
  process.stdout.write(JSON.stringify({ state, player: user.id, ...details }));
}

prepare().catch(() => {
  // The CI terminal inherits stderr. Do not print provider errors or private rows.
  process.exitCode = 1;
});
