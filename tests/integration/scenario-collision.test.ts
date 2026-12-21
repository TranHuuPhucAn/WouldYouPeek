import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import type {
  SessionMutationResponse,
  SessionSnapshot,
} from "@/contracts/session";
import {
  createVerifiedCreator,
  independentClient,
  publishScenarioFixture,
  rpc,
  startSingle,
} from "./helpers/creator-scenarios";
import {
  publishPlaylist,
  raceBehindLock,
  saveProfile,
  selected,
  startPlaylist,
} from "./helpers/playlists";
import { cleanupTestUsers, createVerifiedTestUser } from "./helpers/test-users";

it("lets racing Playlists transfer one active Scenario and keeps both opening choices", async () => {
  const creator = await createVerifiedCreator();
  const learner = await createVerifiedTestUser();
  try {
    await saveProfile(creator);
    const clients = [learner.client, await independentClient(learner)];
    const shared = await publishScenarioFixture(creator);
    const runs: SessionSnapshot[] = [];
    const answer = (s: SessionSnapshot) => {
      const item = s.items[s.currentIndex!];
      return {
        p_session_id: s.id,
        p_item_id: item.id,
        p_option_id: item.challenge.options[0].id,
        p_expected_revision: s.revision,
        p_request_id: randomUUID(),
      };
    };
    for (const name of ["First", "Second"]) {
      const opening = await publishScenarioFixture(creator);
      const playlist = await publishPlaylist(
        creator,
        [selected(opening), selected(shared)],
        name,
      );
      const run = (await startPlaylist(learner, playlist)).session;
      runs.push(
        (
          await rpc<SessionMutationResponse>(
            learner.client,
            "submit_session_answer",
            answer(run),
          )
        ).session,
      );
    }
    const arrivals = await raceBehindLock(
      learner.id,
      0,
      runs.map(
        (s, i) => () =>
          rpc<SessionMutationResponse>(clients[i], "advance_training_session", {
            p_session_id: s.id,
            p_from_item_id: s.items[0].id,
            p_expected_revision: s.revision,
            p_request_id: randomUUID(),
          }),
      ),
    );
    const holder = arrivals.find(
      (r) => r.session.scenarioOwner === undefined,
    )!.session;
    const waiting = arrivals.find(
      (r) => r.session.scenarioOwner?.id === holder.id,
    )!.session;
    expect((await startSingle(learner, shared.id)).id).toBe(holder.id);
    expect(
      (await learner.client.rpc("submit_session_answer", answer(waiting))).error
        ?.message,
    ).toBe("SESSION_CONFLICT");
    const resolve = (revision: number, action: string) =>
      clients[1].rpc("resolve_active_scenario", {
        p_session_id: waiting.id,
        p_revision: waiting.revision,
        p_owner: { id: holder.id, revision },
        p_action: action,
      });
    expect((await resolve(holder.revision, "resume")).data).toBe(holder.id);
    const saved = (
      await rpc<SessionMutationResponse>(
        learner.client,
        "submit_session_answer",
        answer(holder),
      )
    ).session;
    expect((await resolve(holder.revision, "restart")).error?.message).toBe(
      "SESSION_CONFLICT",
    );
    expect((await resolve(saved.revision, "restart")).data).toBe(waiting.id);
    const active = await startSingle(learner, shared.id);
    expect(active).toMatchObject({
      id: waiting.id,
      currentIndex: 1,
      phase: "setup",
      createdAt: waiting.createdAt,
    });
    const previous = await rpc<SessionSnapshot>(
      learner.client,
      "get_training_session",
      { p_session_id: holder.id },
    );
    expect(previous.scenarioOwner?.id).toBe(waiting.id);
    expect(previous.items.map((item) => item.answer)).toEqual([
      saved.items[0].answer,
      null,
    ]);
    await rpc(learner.client, "end_training_session", {
      p_session_id: active.id,
      p_expected_revision: active.revision,
      p_request_id: randomUUID(),
    });
    expect(
      await rpc(learner.client, "resolve_active_scenario", {
        p_session_id: previous.id,
        p_revision: previous.revision,
        p_action: "continue",
        p_owner: null,
      }),
    ).toBe(previous.id);
  } finally {
    await cleanupTestUsers([learner]);
  }
});
