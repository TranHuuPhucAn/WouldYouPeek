import type { SessionSnapshot } from "../../src/contracts/session";
import { fixtureSql, sqlLiteral } from "../../tests/integration/helpers/database";
import {
  finishSession, publishScenarioFixture, startSingle, validContent,
} from "../../tests/integration/helpers/creator-scenarios";
import {
  publishPlaylist, saveProfile, selected, startPlaylist,
} from "../../tests/integration/helpers/playlists";
import type { TestUser } from "../../tests/integration/helpers/test-users";
import { advance, answer } from "./player";

// Worked examples in Melbourne daylight time (UTC+11). Jan 1 is already
// this year locally while the UTC calendar still reads Dec 31.
const today = { instant: "2024-01-02T13:07:21.000Z", local: "Today · 00:07" };
const midnight = { instant: "2024-01-02T13:01:12.000Z", local: "Today · 00:01" };
const yesterday = { instant: "2024-01-02T12:59:32.000Z", local: "Yesterday · 23:59" };
const evening = { instant: "2024-01-02T10:30:03.000Z", local: "Yesterday · 21:30" };
const january = { instant: "2023-12-31T13:05:45.000Z", local: "1 Jan · 00:05" };
const december = { instant: "2023-12-31T12:55:56.000Z", local: "31 Dec 2023 · 23:55" };

function activity(session: SessionSnapshot, last: typeof today, first = last) {
  const id = sqlLiteral(session.id);
  const start = sqlLiteral(first.instant);
  const end = sqlLiteral(last.instant);
  // Attempts and commands are immutable. Reinsert only these fresh fixture
  // records in one transaction, preserving every field except the clocks.
  return `
    update public.training_sessions set created_at = ${start}::timestamptz - interval '1 minute',
      updated_at = ${end}, completed_at = case when completed_at is not null then ${end}::timestamptz end
      where id = ${id};
    with saved as (delete from public.attempts where session_id = ${id} returning *)
    insert into public.attempts
      select (jsonb_populate_record(a::public.attempts, jsonb_build_object('answered_at',
        case when item_id = ${sqlLiteral(session.items[0].id)} then ${start} else ${end} end))).*
      from saved a;
    with saved as (delete from private.session_commands where session_id = ${id} returning *)
    insert into private.session_commands
      select (jsonb_populate_record(c::private.session_commands, jsonb_build_object('created_at',
        case when resulting_revision <= 1 then ${start} else ${end} end))).*
      from saved c;
  `;
}

export async function datedHistory(player: TestUser, creator: TestUser) {
  const suffix = creator.id.slice(0, 8);
  const title = (name: string) => name + " " + suffix;
  const publish = (name: string) =>
    publishScenarioFixture(creator, { ...validContent(), title: title(name) });
  await saveProfile(creator, title("History coach"));
  async function playlist(name: string) {
    const items = [
      selected(await publish(name + " opener")),
      selected(await publish(name + " follow-up")),
    ];
    const published = await publishPlaylist(creator, items, title(name + " practice"));
    const run = (await startPlaylist(player, published)).session;
    return advance(player, await answer(player, run));
  }

  const morning = await playlist("Morning");
  const pending = await answer(player, await playlist("Evening"));
  const archived = await finishSession(player, await playlist("Archive"));
  const solo = await startSingle(player, (await publish("Solo practice")).id);
  fixtureSql(`begin;
    ${activity(morning, today, midnight)}
    ${activity(pending, yesterday, evening)}
    ${activity(archived, january, december)}
    ${activity(solo, december)}
    commit;`);

  const row = (name: string, date: typeof today, session: SessionSnapshot) =>
    ({ title: title(name), ...date, session: session.id });
  return {
    reference: "2024-01-02T14:00:00.000Z",
    timeZone: "Australia/Melbourne",
    morningOpenerChoice: morning.items[0].challenge.options[0].label,
    inProgress: {
      scenarios: [row("Morning follow-up", today, morning), row("Solo practice", december, solo)],
      playlists: [row("Morning practice", today, morning), row("Evening practice", yesterday, pending)],
    },
    completed: {
      scenarios: [
        row("Morning opener", midnight, morning),
        row("Evening follow-up", yesterday, pending),
        row("Evening opener", evening, pending),
        row("Archive follow-up", january, archived),
        row("Archive opener", december, archived),
      ],
      playlists: [row("Archive practice", january, archived)],
    },
  };
}
