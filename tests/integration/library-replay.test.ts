import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import type {
  SessionMutationResponse,
  SessionSnapshot,
} from "@/contracts/session";
import type { ReplayItem, ReplayScenario } from "@/contracts/library";
import {
  createVerifiedCreator,
  finishSession,
  independentClient,
  publishScenarioFixture,
  rpc,
  startSingle,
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
    let firstAccess: string | undefined;
    for (const expected of [[first], [second, first]]) {
      run = await answer(run);
      expect(await list()).toEqual(expected);
      await rpc(fresh, "record_session_resume", {
        p_session_id: run.id,
        p_request_id: randomUUID(),
        p_expected_revision: run.revision,
      });
      const visited = await rpc<import("@/contracts/history").ScenarioHistory>(
        fresh,
        "get_scenario_history",
      );
      expect(visited.scenarios[0].accessedAt).toBe(visited.runs[0].accessedAt);
      if (expected.length === 1) firstAccess = visited.scenarios[0].accessedAt;
      else expect(visited.scenarios[1].accessedAt).toBe(firstAccess);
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
    const history = async () =>
      (
        await rpc<import("@/contracts/history").ScenarioHistory>(
          fresh,
          "get_scenario_history",
        )
      ).scenarios;
    expect(await history()).toMatchObject([
      {
        scenarioId: run.items[2].challenge.id,
        sessionId: run.id,
        completed: false,
      },
      {
        scenarioId: second,
        sessionId: run.id,
        completed: true,
        reviewRevision: 3,
      },
      {
        scenarioId: first,
        sessionId: run.id,
        completed: true,
        reviewRevision: 1,
      },
    ]);
    const beforeDelayedVisit = await history();
    // The first tab opened the first item's review before the other tab advanced.
    await rpc(fresh, "record_session_resume", {
      p_session_id: run.id,
      p_expected_revision: 1,
      p_request_id: randomUUID(),
    });
    const afterDelayedVisit = await history();
    expect(afterDelayedVisit.map((item) => item.scenarioId)).toEqual([
      first,
      run.items[2].challenge.id,
      second,
    ]);
    expect(afterDelayedVisit.slice(1)).toEqual(beforeDelayedVisit.slice(0, 2));
    expect(await rpc(owner.client, "list_replay_scenarios")).toEqual([]);
    const start = { p_request_id: randomUUID(), p_scenario_id: first };
    expect(
      (await owner.client.rpc("replay_answered_scenario", start)).error
        ?.message,
    ).toBe("SCENARIO_UNAVAILABLE");
    const replay = await rpc<SessionSnapshot>(
      fresh,
      "replay_answered_scenario",
      start,
    );
    expect(await rpc(fresh, "replay_answered_scenario", start)).toEqual(replay);
    const read = (id: string) =>
      rpc<SessionSnapshot>(fresh, "get_training_session", { p_session_id: id });
    expect(await read(run.id)).toMatchObject({
      status: "in_progress",
      items: run.items,
    });
    expect(await list()).toEqual([second, first]);
    expect(
      (await history()).filter((item) => item.scenarioId === first),
    ).toMatchObject([{ sessionId: replay.id, completed: false }]);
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
    expect(last.id).toBe(replay.id);
    expect(Date.parse(last.createdAt)).toBeGreaterThan(
      Date.parse(locked.createdAt),
    );
    expect(await list()).toEqual([second, first]);
    expect((await read(last.id)).items[0].answer).toBeNull();
    expect(await read(replay.id)).toMatchObject({
      phase: "setup",
      revision: locked.revision + 1,
    });
    expect(await rpc(fresh, "replay_answered_scenario", start)).toEqual(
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
    const current = await answer(run);
    const replayCurrent = {
      p_scenario_id: current.items[2].challenge.id,
      p_active_id: current.id,
      p_revision: current.revision,
      p_request_id: randomUUID(),
    };
    const restarted = await rpc<SessionSnapshot>(
      fresh,
      "replay_answered_scenario",
      replayCurrent,
    );
    expect(restarted).toMatchObject({
      id: current.id,
      phase: "setup",
      currentIndex: 2,
      createdAt: current.createdAt,
    });
    expect(restarted.items).toEqual(run.items);
    const answeredAgain = await answer(restarted, 1);
    expect(await rpc(fresh, "replay_answered_scenario", replayCurrent)).toEqual(
      answeredAgain,
    );
  } finally {
    await cleanupTestUsers([learner]);
  }
});

it("qualifies whole Playlist runs and keeps each completed run in History during replay", async () => {
  const owner = await createVerifiedCreator();
  const learner = await createVerifiedTestUser();
  try {
    await saveProfile(owner);
    const first = selected(await publishScenarioFixture(owner));
    const second = selected(await publishScenarioFixture(owner));
    const playlist = await publishPlaylist(owner, [first, second]);
    const client = learner.client;
    const firstCard = { kind: "scenario", id: first.scenarioId };
    const secondCard = { kind: "scenario", id: second.scenarioId };
    const playlistCard = { kind: "playlist", id: playlist.id };
    const list = async () =>
      (await rpc<ReplayItem[]>(client, "list_replay_items")).map(
        ({ kind, id }) => ({ kind, id }),
      );
    const replay = (confirmation = {}) =>
      rpc<SessionSnapshot>(client, "replay_library_item", {
        p_kind: "playlist",
        p_id: playlist.id,
        p_request_id: randomUUID(),
        ...confirmation,
      });
    async function playItem(run: SessionSnapshot) {
      const item = run.items[run.currentIndex!];
      const { session: review } = await rpc<SessionMutationResponse>(
        client,
        "submit_session_answer",
        {
          p_session_id: run.id,
          p_item_id: item.id,
          p_option_id: item.challenge.options[0].id,
          p_expected_revision: run.revision,
          p_request_id: randomUUID(),
        },
      );
      return (
        await rpc<SessionMutationResponse>(client, "advance_training_session", {
          p_session_id: run.id,
          p_from_item_id: item.id,
          p_expected_revision: review.revision,
          p_request_id: randomUUID(),
        })
      ).session;
    }
    const partial = await playItem(
      (await startPlaylist(learner, playlist)).session,
    );
    await rpc(client, "end_training_session", {
      p_session_id: partial.id,
      p_expected_revision: partial.revision,
      p_request_id: randomUUID(),
    });
    expect(await list()).toEqual([firstCard]);
    expect(await rpc(client, "get_scenario_history")).toMatchObject({
      runs: [],
      scenarios: [
        {
          scenarioId: first.scenarioId,
          sessionId: partial.id,
          completed: true,
        },
      ],
    });
    const single = await finishSession(
      learner,
      await startSingle(learner, second.scenarioId),
    );
    expect(await list()).toEqual([secondCard, firstCard]);
    expect(
      (
        await client.rpc("replay_library_item", {
          p_kind: "playlist",
          p_id: playlist.id,
          p_request_id: randomUUID(),
        })
      ).error?.message,
    ).toBe("PLAYLIST_UNAVAILABLE");

    const complete = await finishSession(
      learner,
      (await startPlaylist(learner, playlist)).session,
    );
    const recent = [playlistCard, secondCard, firstCard];
    expect(await list()).toEqual(recent);
    expect(await rpc(owner.client, "list_replay_items")).toEqual([]);
    const fresh = await replay();
    expect(fresh.id).not.toBe(complete.id);
    expect(fresh.items.every((item) => item.answer === null)).toBe(true);
    expect(await list()).toEqual(recent);
    expect(await replay()).toMatchObject({
      id: fresh.id,
      revision: fresh.revision,
      fullyAnswered: false,
    });
    const replacement = await replay({
      p_active_id: fresh.id,
      p_revision: fresh.revision,
    });
    const halfway = await playItem(replacement);
    expect(await list()).toEqual([firstCard, playlistCard, secondCard]);
    const finished = await playItem(halfway);
    expect(await list()).toEqual(recent);
    expect(await rpc(client, "get_scenario_history")).toMatchObject({
      runs: [{ id: finished.id, status: "completed" }],
    });
    const history = await rpc<{ sessions: { id: string; status: string }[] }>(
      client,
      "list_training_sessions",
    );
    expect(history.sessions.map((row) => [row.id, row.status])).toEqual([
      [finished.id, "completed"],
      [fresh.id, "ended"],
      [complete.id, "completed"],
      [single.id, "completed"],
      [partial.id, "ended"],
    ]);
    expect(
      await rpc(client, "get_training_session", { p_session_id: complete.id }),
    ).toEqual(complete);
  } finally {
    await cleanupTestUsers([learner]);
  }
});

it("shows the latest eligible standalone attempt for each Scenario in the learner's History", async () => {
  const owner = await createVerifiedCreator();
  const learner = await createVerifiedTestUser();
  try {
    await saveProfile(owner);
    const first = await publishScenarioFixture(owner);
    const second = await publishScenarioFixture(owner);
    const run = await startSingle(learner, first.id);
    const item = run.items[0];
    await rpc(learner.client, "submit_session_answer", {
      p_session_id: run.id,
      p_item_id: item.id,
      p_option_id: item.challenge.options[0].id,
      p_request_id: randomUUID(),
      p_expected_revision: run.revision,
    });
    const history = () =>
      rpc<import("@/contracts/history").ScenarioHistory>(
        learner.client,
        "get_scenario_history",
      );
    expect((await history()).scenarios).toMatchObject([
      { scenarioId: first.id, completed: true, sessionId: run.id },
    ]);
    await rpc(learner.client, "advance_training_session", {
      p_session_id: run.id,
      p_from_item_id: item.id,
      p_expected_revision: 1,
      p_request_id: randomUUID(),
    });
    const replay = await startSingle(learner, first.id);
    const other = await startSingle(learner, second.id);
    expect((await history()).scenarios).toMatchObject([
      { scenarioId: second.id, title: other.title, completed: false },
      {
        scenarioId: first.id,
        title: other.title,
        sessionId: replay.id,
        completed: false,
      },
    ]);
    await rpc(learner.client, "record_session_resume", {
      p_session_id: replay.id,
      p_request_id: randomUUID(),
      p_expected_revision: replay.revision,
    });
    const revisited = await history();
    expect(revisited.scenarios.map((s) => s.sessionId)).toEqual([
      replay.id,
      other.id,
    ]);
    expect(await history()).toEqual(revisited);
    await rpc(learner.client, "end_training_session", {
      p_session_id: replay.id,
      p_expected_revision: 0,
      p_request_id: randomUUID(),
    });
    expect(
      (await history()).scenarios.find((s) => s.scenarioId === first.id),
    ).toMatchObject({ sessionId: run.id, completed: true });
    expect(await rpc(owner.client, "get_scenario_history")).toEqual({
      hasSessions: false,
      scenarios: [],
      runs: [],
    });
  } finally {
    await cleanupTestUsers([learner]);
  }
});
