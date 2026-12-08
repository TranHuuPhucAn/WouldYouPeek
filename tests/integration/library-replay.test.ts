import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import type {
  SessionMutationResponse,
  SessionSnapshot,
} from "@/contracts/session";
import type { ReplayScenario } from "@/contracts/library";
import {
  createVerifiedCreator,
  independentClient,
  publishScenarioFixture,
  rpc,
} from "./helpers/creator-scenarios";
import {
  publishPlaylist,
  saveProfile,
  selected,
  startPlaylist,
} from "./helpers/playlists";
import { cleanupTestUsers, createVerifiedTestUser } from "./helpers/test-users";

it("replays only locked choices across visits, preserving playlist and standalone answers", async () => {
  const owner = await createVerifiedCreator();
  const learner = await createVerifiedTestUser();
  try {
    await saveProfile(owner, "Replay coach");
    const selections = [];
    for (let index = 0; index < 5; index++)
      selections.push(selected(await publishScenarioFixture(owner)));
    const playlist = await publishPlaylist(owner, selections);
    let run = (await startPlaylist(learner, playlist)).session;
    let fresh = learner.client;
    const list = async () =>
      (await rpc<ReplayScenario[]>(fresh, "list_replay_scenarios")).map(
        (s) => s.id,
      );
    expect(await list()).toEqual([]);
    const [first, second] = run.items.map((item) => item.challenge.id);
    async function answer(session: SessionSnapshot, option = 0) {
      const item = session.items[session.currentIndex!];
      return (
        await rpc<SessionMutationResponse>(fresh, "submit_session_answer", {
          p_session_id: session.id,
          p_item_id: item.id,
          p_option_id: item.challenge.options[option].id,
          p_request_id: randomUUID(),
          p_expected_revision: session.revision,
        })
      ).session;
    }
    for (const expected of [[first], [second, first]]) {
      run = await answer(run);
      expect(await list()).toEqual(expected);
      run = (
        await rpc<SessionMutationResponse>(fresh, "advance_training_session", {
          p_session_id: run.id,
          p_from_item_id: run.items[run.currentIndex!].id,
          p_request_id: randomUUID(),
          p_expected_revision: run.revision,
        })
      ).session;
    }
    expect(run.currentIndex).toBe(2);
    expect(await rpc(owner.client, "list_replay_scenarios")).toEqual([]);
    const start = { p_request_id: randomUUID(), p_scenario_id: first };
    expect(await rpc(fresh, "replay_answered_scenario", start)).toMatchObject({
      id: run.id,
      revision: run.revision,
    });
    expect(
      (await owner.client.rpc("replay_answered_scenario", start)).error
        ?.message,
    ).toBe("SCENARIO_UNAVAILABLE");
    expect(
      await rpc(fresh, "replay_answered_scenario", {
        ...start,
        p_active_id: run.id,
        p_revision: run.revision - 1,
      }),
    ).toMatchObject({ id: run.id, revision: run.revision });
    const confirm = { ...start, p_active_id: run.id, p_revision: run.revision };
    const replay = await rpc<SessionSnapshot>(
      fresh,
      "replay_answered_scenario",
      confirm,
    );
    expect(await rpc(fresh, "replay_answered_scenario", confirm)).toEqual(
      replay,
    );
    const read = (id: string) =>
      rpc<SessionSnapshot>(fresh, "get_training_session", { p_session_id: id });
    expect(await read(run.id)).toMatchObject({
      status: "ended",
      items: run.items,
    });
    expect(await list()).toEqual([second, first]);
    const next = await read(replay.id);
    expect(next.items[0].answer).toBeNull();
    const locked = await answer(next, 1);
    expect(await list()).toEqual([first, second]);
    const again = { p_request_id: randomUUID(), p_scenario_id: first };
    expect(await rpc(fresh, "replay_answered_scenario", again)).toMatchObject({
      id: replay.id,
      revision: locked.revision,
      fullyAnswered: true,
    });
    const last = await rpc<SessionSnapshot>(fresh, "replay_answered_scenario", {
      ...again,
      p_active_id: replay.id,
      p_revision: locked.revision,
    });
    fresh = await independentClient(learner);
    expect(await list()).toEqual([first, second]);
    expect((await read(last.id)).items[0].answer).toBeNull();
    expect(await read(replay.id)).toMatchObject({
      status: "completed",
      items: locked.items,
    });
    expect(await rpc(fresh, "replay_answered_scenario", confirm)).toEqual(
      await read(replay.id),
    );
    await rpc(fresh, "end_training_session", {
      p_session_id: last.id,
      p_expected_revision: last.revision,
      p_request_id: randomUUID(),
    });
    const direct = await rpc<SessionSnapshot>(
      fresh,
      "replay_answered_scenario",
      { p_scenario_id: second, p_request_id: randomUUID() },
    );
    expect(direct.target).toEqual({ kind: "scenario", scenarioId: second });
    expect(direct.items[0].answer).toBeNull();
    expect((await read(run.id)).items[0].answer).toEqual(run.items[0].answer);
  } finally {
    await cleanupTestUsers([learner]);
  }
});
