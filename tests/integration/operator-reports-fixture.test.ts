import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";
import type { OperatorReportDetail } from "@/contracts/moderation";
import { independentClient, rpc } from "./helpers/creator-scenarios";
import { createOperator, publicationTarget, submitReport } from "./helpers/moderation";
import { createVerifiedTestUser, type TestUser } from "./helpers/test-users";

function prepare(action: "apply" | "reset") {
  return execFileSync(process.execPath, [
    "--import", "tsx", "scripts/ticket-review/prepare.ts", action, "operator-reports",
  ], { encoding: "utf8" });
}

it("pins player receipts and resets only the prepared queue examples and operator access", async () => {
  const peer = await createOperator();
  const outsider = await createVerifiedTestUser();
  const { actors, moderation } = JSON.parse(prepare("apply"));
  const login = async (actor: TestUser) => ({
    ...actor, client: await independentClient(actor),
  });
  const operator = await login(actors.operator);
  const player = await login(actors.player);
  const creator = await login(actors.creator);
  const detail = (id: string) =>
    rpc<OperatorReportDetail>(operator.client, "get_operator_report", { p_report_id: id });
  for (const status of ["open", "resolved"]) {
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
  expect(next.moderation.open.id).not.toBe(moderation.open.id);
  for (const id of [moderation.open.id, moderation.resolved.id, submitted.report.id]) {
    expect((await peer.client.rpc("get_operator_report", { p_report_id: id })).error?.message).toBe("REPORT_NOT_FOUND");
  }
  expect((await peer.client.rpc("get_operator_report", { p_report_id: other.report.id })).error).toBeNull();
  prepare("reset");
}, 60000);
