import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";
import type { CreatorDraftContent } from "@/contracts/creator";
import { answer } from "../../scripts/ticket-review/player";
import {
  createDraftFixture,
  createVerifiedCreator,
  publishScenarioFixture,
  rpc,
  startSingle,
} from "./helpers/creator-scenarios";
import { createLocalTestClient } from "./helpers/local-supabase";
import { fixture, objectPath, uploadedContent, uploadReady } from "./helpers/videos";
import { createVerifiedTestUser } from "./helpers/test-users";
import { fixtureSql, sqlLiteral } from "./helpers/database";
import { assertDisposableTarget } from "../../scripts/local-target.mjs";

function prepare(action: "apply" | "reset" | "sign-in", actor?: unknown) {
  return execFileSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "scripts/ticket-review/prepare.ts",
      action,
      "creator-preview",
    ],
    { encoding: "utf8", input: JSON.stringify(actor) },
  );
}

it("replaces only the tagged preview creator and preserves another creator's saved work", async () => {
  const other = await createVerifiedCreator();
  const draft = await createDraftFixture(other);
  const progress = await answer(
    other,
    await startSingle(other, "bind-clove-smoke-contest"),
  );
  const admin = createLocalTestClient("admin");
  const apply = () => JSON.parse(prepare("apply"));
  const first = apply();
  const sessions = (id: string) => Number(fixtureSql(
    `select count(*) from auth.sessions where user_id = ${sqlLiteral(id)}`,
  ));
  expect(first.actors.creator.id).toBe(first.player);
  expect(first.actors.player.id).not.toBe(first.player);
  const before = sessions(first.player);
  const playerBefore = sessions(first.actors.player.id);
  prepare("sign-in", first.actors.creator);
  expect(sessions(first.player)).toBe(before + 1);
  expect(sessions(first.actors.player.id)).toBe(playerBefore);
  prepare("sign-in", first.actors.player);
  expect(sessions(first.actors.player.id)).toBe(playerBefore + 1);
  expect(sessions(first.player)).toBe(before + 1);
  expect(first.drafts.upload.id).toBe(first.drafts.upload.path.split("/")[3]);
  for (const source of ["upload", "youtube"]) {
    const { path, expected } = first.drafts[source] as {
      path: string;
      expected: CreatorDraftContent;
    };
    expect(path).toMatch(/^\/creator\/scenarios\/[a-f0-9-]{36}\/review$/);
    expect(expected.source.kind === "uploaded").toBe(source === "upload");
    expect(expected.context.length).toBeGreaterThan(1500);
    expect(expected.knownFacts.length).toBeGreaterThan(0);
    expect(expected.unknowns.length).toBeGreaterThan(0);
    expect(expected.options.map((o) => o.assessment)).toEqual([
      "recommended",
      "reasonable",
      "risky",
    ]);
    expect(expected.observedAction.optionId).toBe(expected.options[0].id);
    expect(expected.analysis.rationale).toBeTruthy();
    for (const choice of expected.options) {
      expect(choice.explanation).toBeTruthy();
      expect(choice.risks.length).toBeGreaterThan(0);
      expect(choice.acceptableWhen.length).toBeGreaterThan(0);
    }
  }
  const second = apply();
  expect(second.player).not.toBe(first.player);
  expect(
    (await admin.auth.admin.getUserById(first.player)).data.user,
  ).toBeNull();
  prepare("reset");
  expect(
    (await admin.auth.admin.getUserById(second.player)).data.user,
  ).toBeNull();
  expect(
    await rpc(other.client, "get_creator_scenario", {
      p_scenario_id: draft.id,
    }),
  ).toEqual(draft);
  expect(
    await rpc(other.client, "get_training_session", {
      p_session_id: progress.id,
    }),
  ).toMatchObject({
    items: [{ answer: progress.items[0].answer }],
  });
}, 90000);

it("reset retains the published recording and Locked Choice across reapplication", async () => {
  const creator = await createVerifiedCreator({
    review_fixture: assertDisposableTarget().runId + "/creator-preview",
  });
  const bytes = await fixture();
  const video = await uploadReady(creator, bytes);
  const scenario = await publishScenarioFixture(creator, uploadedContent(video.id));
  const learner = await createVerifiedTestUser();
  const saved = await answer(learner, await startSingle(learner, scenario.id));
  prepare("reset");
  const next = JSON.parse(prepare("apply"));
  expect(next.player).not.toBe(creator.id);
  expect(next.drafts.upload.id).not.toBe(scenario.id);
  expect(await rpc(learner.client, "get_training_session", {
    p_session_id: saved.id,
  })).toMatchObject({ items: [{ answer: saved.items[0].answer }] });
  const { data } = await createLocalTestClient("admin").storage
    .from("creator-vods").download(objectPath(creator, video.id));
  expect(Buffer.from(await data!.arrayBuffer())).toEqual(bytes);
  prepare("reset");
}, 90000);

it("recovers a tagged account after creation and after upload before draft creation", async () => {
  const tag = { review_fixture: assertDisposableTarget().runId + "/creator-preview" };
  const admin = createLocalTestClient("admin");
  const first = await createVerifiedTestUser({}, tag);
  prepare("reset");
  expect((await admin.auth.admin.getUserById(first.id)).data.user).toBeNull();
  const partial = await createVerifiedCreator(tag);
  const video = await uploadReady(partial, await fixture());
  const fresh = JSON.parse(prepare("apply"));
  expect(fresh.player).not.toBe(partial.id);
  expect((await admin.auth.admin.getUserById(partial.id)).data.user).toBeNull();
  const { data, error } = await admin.storage.from("creator-vods").list(partial.id + "/" + video.id);
  expect(error).toBeNull();
  expect(data).toEqual([]);
  prepare("reset");
}, 90000);
