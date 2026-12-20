import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import type { OperatorReportDetail } from "@/contracts/moderation";
import type { CreatorScenarioSnapshot } from "@/contracts/creator";
import type { SessionSnapshot } from "@/contracts/session";
import { finishSession, independentClient, rpc, saveDraftFixture, startSingle } from "./helpers/creator-scenarios";
import { createOperator, publicationTarget, setVisibility, submitReport } from "./helpers/moderation";
import { republishScenario, withdrawScenario } from "./helpers/playlists";
import { createVerifiedTestUser, type TestUser } from "./helpers/test-users";
import type { operatorReports } from "../../scripts/ticket-review/operator-reports";

function prepare(action: "apply" | "reset") {
  return execFileSync(process.execPath, [
    "--import", "tsx", "scripts/ticket-review/prepare.ts", action, "operator-reports",
  ], { encoding: "utf8" });
}

it("pins player receipts and resets only the prepared queue examples and operator access", async () => {
  const peer = await createOperator();
  const outsider = await createVerifiedTestUser();
  const { actors, moderation }: {
    actors: Record<string, TestUser>;
    moderation: Awaited<ReturnType<typeof operatorReports>>;
  } = JSON.parse(prepare("apply"));
  const login = async (actor: TestUser) => ({
    ...actor, client: await independentClient(actor),
  });
  const operator = await login(actors.operator);
  const player = await login(actors.player);
  const creator = await login(actors.creator);
  const detail = (id: string) =>
    rpc<OperatorReportDetail>(operator.client, "get_operator_report", { p_report_id: id });
  for (const status of ["open", "resolved"] as const) {
    const expected = moderation[status];
    const actual = await detail(expected.id);
    expect(actual.report).toMatchObject({
      status, scenarioId: expected.scenarioId, contentVersion: expected.reportedVersion,
    });
    expect(actual.visibility.currentContentVersion).toBe(expected.currentVersion);
    expect(actual.visibility.hidden).toBe(status === "resolved");
    for (const account of [player, creator]) {
      const denied = await account.client.rpc("get_operator_report", { p_report_id: expected.id });
      expect(denied.error?.message).toBe("OPERATOR_REQUIRED");
      expect(denied.data).toBeNull();
    }
  }
  expect(moderation.open.currentVersion).not.toBe(moderation.open.reportedVersion);
  const studio = (id: string) => rpc<CreatorScenarioSnapshot>(
    creator.client, "get_creator_scenario", { p_scenario_id: id },
  );
  const withdrawn = await studio(moderation.withdrawn.scenarioId);
  expect(withdrawn).toMatchObject({
    readiness: { canReview: true }, review: null,
    publication: { state: "withdrawn", operatorVisibility: { hidden: false } },
  });
  expect((await republishScenario(creator, withdrawn)).publication.state).toBe("published");
  const held = await studio(moderation.resolved.scenarioId);
  const { report } = await detail(moderation.resolved.id);
  for (const secret of [report.detail, report.operatorNote!]) {
    expect(JSON.stringify(held)).not.toContain(secret);
    expect(JSON.stringify(moderation)).not.toContain(secret);
  }
  const edited = await saveDraftFixture(creator, held, {
    ...held.draft.content, question: "Who can cover your next move?",
  });
  const revised = await republishScenario(creator, edited);
  for (const snapshot of [held, edited, revised]) {
    expect(snapshot.publication.operatorVisibility).toMatchObject({
      hidden: true, reason: "Review the timing and source context.",
    });
  }
  await withdrawScenario(creator, revised);
  await setVisibility(operator, held.id, 1, false);
  expect((await studio(held.id)).publication.state).toBe("withdrawn");

  const { scenarioId, saved, reportedVersion, currentVersion } = moderation.open;
  expect(await studio(scenarioId)).toMatchObject({
    readiness: { canReview: false },
    publication: { state: "published", currentVersion, hasUnpublishedChanges: true },
  });
  const readSession = (actor: TestUser, id: string) =>
    rpc<SessionSnapshot>(actor.client, "get_training_session", { p_session_id: id });
  const original = await readSession(player, saved.sessionId);
  expect(original.items[0].challenge.contentVersion).toBe(reportedVersion);
  expect(original.items[0].answer?.result).toMatchObject({
    contentVersion: reportedVersion, selectedOptionId: saved.choice.id,
  });
  await setVisibility(operator, scenarioId, 0);
  expect((await outsider.client.rpc("start_selected_training_session", {
    p_request_id: randomUUID(), p_target: { kind: "scenario", scenarioId },
  })).error?.message).toBe("SCENARIO_UNAVAILABLE");
  expect((await player.client.rpc("get_library_preview", {
    p_scenario_id: scenarioId,
  })).error?.message).toBe("SCENARIO_UNAVAILABLE");
  expect(await readSession(player, saved.sessionId)).toEqual(original);
  await setVisibility(operator, scenarioId, 1, false);
  expect((await publicationTarget(scenarioId)).contentVersion).toBe(currentVersion);
  expect((await detail(moderation.open.id)).report.status).toBe("open");
  const independent = await finishSession(outsider, await startSingle(outsider, scenarioId));
  const preview = await publicationTarget(moderation.fresh.scenarioId);
  expect(preview.contentVersion).toBe(moderation.fresh.currentVersion);
  const submitted = await submitReport(player, preview, "broken_video");
  expect(submitted.duplicate).toBe(false);
  expect((await detail(submitted.report.id)).report.contentVersion).toBe(preview.contentVersion);
  const other = await submitReport(outsider, preview);
  await rpc(operator.client, "enable_creator");
  prepare("reset");
  expect(await rpc(peer.client, "get_operator_access")).toBe(true);
  expect((await operator.client.rpc("get_operator_access")).data).not.toBe(true);
  const next = JSON.parse(prepare("apply"));
  expect(await readSession(outsider, independent.id)).toEqual(independent);
  expect(next.moderation.open.id).not.toBe(moderation.open.id);
  for (const id of [moderation.open.id, moderation.resolved.id, submitted.report.id]) {
    expect((await peer.client.rpc("get_operator_report", { p_report_id: id })).error?.message).toBe("REPORT_NOT_FOUND");
  }
  expect((await peer.client.rpc("get_operator_report", { p_report_id: other.report.id })).error).toBeNull();
  prepare("reset");
}, 60000);
