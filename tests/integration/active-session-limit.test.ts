import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import type {
  CreateSessionResponse,
  SessionSnapshot,
} from "@/contracts/session";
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

it("admits one last start across clients and keeps every unfinished target resumable", async () => {
  const owner = await createVerifiedCreator();
  const learner = await createVerifiedTestUser();
  const other = await createVerifiedTestUser();
  try {
    await saveProfile(owner);
    const client = learner.client;
    const secondClient = await independentClient(learner);
    const scenarios = [];
    for (let n = 0; n < 51; n++)
      scenarios.push(await publishScenarioFixture(owner));
    const [first, last] = scenarios.slice(49);
    const playlist = await publishPlaylist(owner, [
      selected(first),
      selected(last),
    ]);
    const end = (s: SessionSnapshot) =>
      rpc(client, "end_training_session", {
        p_session_id: s.id,
        p_expected_revision: s.revision,
        p_request_id: randomUUID(),
      });

    await finishSession(learner, await startSingle(learner, first.id));
    await end(await startSingle(learner, last.id));
    const originalStart = {
      p_request_id: randomUUID(),
      p_target: { kind: "scenario", scenarioId: scenarios[0].id },
    };
    const original = await rpc<CreateSessionResponse>(
      client,
      "start_selected_training_session",
      originalStart,
    );
    const runs = [original.session];
    for (const scenario of scenarios.slice(1, 49))
      runs.push(await startSingle(learner, scenario.id));
    const oldest = runs[0];
    await rpc(client, "submit_session_answer", {
      p_session_id: oldest.id,
      p_item_id: oldest.items[0].id,
      p_option_id: oldest.items[0].challenge.options[0].id,
      p_expected_revision: 0,
      p_request_id: randomUUID(),
    });
    const demo = await rpc<CreateSessionResponse>(
      client,
      "start_training_session",
      { p_request_id: randomUUID() },
    );
    expect(demo.created).toBe(true);
    await end(demo.session);

    // A collision on the first item happens after capacity is checked. Neither
    // the named deletion nor the new preference can survive a failed start.
    const blocker = await startSingle(
      learner,
      demo.session.items[0].challenge.id,
    );
    const failed = await client
      .rpc("start_training_session", { p_request_id: randomUUID() })
      .setHeader("x-replace-session", oldest.id)
      .setHeader("x-remember-replacement", "true");
    expect(failed.error?.message).toBe("ACTIVE_SESSION_EXISTS");
    const afterFailure = await rpc<SessionSnapshot>(
      secondClient,
      "get_training_session",
      { p_session_id: oldest.id },
    );
    expect(afterFailure.items[0].answer).toBeTruthy();
    await end(blocker);
    const replay = await rpc<SessionSnapshot>(
      client,
      "replay_answered_scenario",
      {
        p_scenario_id: first.id,
        p_request_id: randomUUID(),
      },
    );
    expect(replay.phase).toBe("setup");
    await end(replay);
    const list = await startPlaylist(learner, playlist);
    expect(list.created).toBe(true);
    expect((await startPlaylist(learner, playlist)).session.id).toBe(
      list.session.id,
    );
    // The Playlist takes the last slot, but its upcoming Scenario is unclaimed.
    expect(
      await rpc(client, "get_active_scenario_session", {
        p_scenario_id: last.id,
      }),
    ).toBeNull();
    expect(
      (
        await secondClient.rpc("start_selected_training_session", {
          p_request_id: randomUUID(),
          p_target: { kind: "scenario", scenarioId: last.id },
        })
      ).error?.message,
    ).toBe("SESSION_LIMIT_REACHED");
    await end(list.session);

    const start = (c: typeof client, id: string) =>
      c.rpc("start_selected_training_session", {
        p_request_id: randomUUID(),
        p_target: { kind: "scenario", scenarioId: id },
      });
    const race = await Promise.all([
      start(client, first.id),
      start(secondClient, last.id),
    ]);
    expect(race.filter((r) => r.error === null)).toHaveLength(1);
    expect(race.find((r) => r.error)?.error?.message).toBe(
      "SESSION_LIMIT_REACHED",
    );
    const winner = race.find((r) => r.data)!.data.session;
    const saved = await startSingle(learner, oldest.items[0].challenge.id);
    expect(saved).toMatchObject({
      id: oldest.id,
      createdAt: oldest.createdAt,
      phase: "review",
    });
    expect(saved.items[0].answer).toBeTruthy();
    expect((await startSingle(other, first.id)).phase).toBe("setup");
    const losingScenario = winner.target.scenarioId === first.id ? last : first;
    const replacement = {
      p_request_id: randomUUID(),
      p_target: { kind: "scenario", scenarioId: losingScenario.id },
    };
    const replace = (id: string) =>
      client
        .rpc("start_selected_training_session", replacement)
        .setHeader("x-replace-session", id)
        .setHeader("x-remember-replacement", "true");
    const stale = await replace(runs[1].id);
    expect(JSON.parse(stale.error!.details).activeSession).toMatchObject({
      id: oldest.id,
      answeredCount: 1,
    });
    expect((await start(secondClient, losingScenario.id)).error?.message).toBe(
      "SESSION_LIMIT_REACHED",
    );
    const accepted = await replace(oldest.id);
    expect(accepted.error).toBeNull();
    const preference = (account: typeof learner) =>
      account.client
        .from("profiles")
        .select("automatic_replacement")
        .eq("user_id", account.id)
        .single();
    expect((await preference(learner)).data).toEqual({
      automatic_replacement: true,
    });
    expect((await preference(other)).data).toEqual({
      automatic_replacement: false,
    });
    expect((await replace(oldest.id)).data).toMatchObject({
      replayed: true,
      session: { id: accepted.data.session.id },
    });
    expect(
      (await client.rpc("get_training_session", { p_session_id: oldest.id }))
        .error,
    ).toBeTruthy();
    const changedChoice = await client
      .rpc("start_selected_training_session", replacement)
      .setHeader("x-replace-session", oldest.id);
    expect(changedChoice.error?.message).toBe("IDEMPOTENCY_CONFLICT");
    // The second device can now start at capacity without naming a run.
    const automatic = await start(secondClient, scenarios[0].id);
    expect(automatic.error).toBeNull();
    expect(
      (await client.rpc("get_training_session", { p_session_id: runs[1].id }))
        .error?.message,
    ).toBe("SESSION_NOT_FOUND");
    await rpc(secondClient, "restore_capacity_warnings");
    expect((await replace(oldest.id)).data.session.id).toBe(
      accepted.data.session.id,
    );
    const waiting = {
      p_request_id: randomUUID(),
      p_target: { kind: "scenario", scenarioId: scenarios[1].id },
    };
    const atLimit = await client.rpc(
      "start_selected_training_session",
      waiting,
    );
    expect(atLimit.error?.message).toBe("SESSION_LIMIT_REACHED");
    const named = JSON.parse(atLimit.error!.details).activeSession;
    expect(named.id).toBe(runs[2].id);
    await end(accepted.data.session);
    const free = await client
      .rpc("start_selected_training_session", waiting)
      .setHeader("x-replace-session", named.id);
    expect(free.error).toBeNull();
    expect(
      await rpc(secondClient, "get_training_session", {
        p_session_id: named.id,
      }),
    ).toMatchObject({ id: named.id });
    await end(free.data.session);
    const retired = await client.rpc(
      "start_selected_training_session",
      originalStart,
    );
    expect(retired.error?.message).toBe("SESSION_NOT_FOUND");
    await end(winner);
    const same = await Promise.all([
      start(client, first.id),
      start(secondClient, first.id),
    ]);
    expect(same.map((r) => r.error)).toEqual([null, null]);
    expect(same[0].data.session.id).toBe(same[1].data.session.id);
  } finally {
    await cleanupTestUsers([learner, other]);
  }
});
