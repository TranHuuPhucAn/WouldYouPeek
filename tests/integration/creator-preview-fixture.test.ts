import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";
import type { CreatorDraftContent } from "@/contracts/creator";
import { answer } from "../../scripts/ticket-review/player";
import {
  createDraftFixture,
  createVerifiedCreator,
  rpc,
  startSingle,
} from "./helpers/creator-scenarios";
import { createLocalTestClient } from "./helpers/local-supabase";

function prepare(action: "apply" | "reset") {
  return execFileSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "scripts/ticket-review/prepare.ts",
      action,
      "creator-preview",
    ],
    { encoding: "utf8" },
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
