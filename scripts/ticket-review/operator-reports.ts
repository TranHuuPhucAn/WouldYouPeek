import { randomUUID } from "node:crypto";
import {
  publishScenarioFixture,
  rpc,
  saveDraftFixture,
  validContent,
} from "../../tests/integration/helpers/creator-scenarios";
import { republishScenario } from "../../tests/integration/helpers/playlists";
import {
  publicationTarget,
  setVisibility,
  submitReport,
} from "../../tests/integration/helpers/moderation";
import type { TestUser } from "../../tests/integration/helpers/test-users";

export async function operatorReports(player: TestUser, creator: TestUser, operator: TestUser) {
  // Retained publications from earlier applications have different titles.
  const suffix = creator.id.slice(0, 8);
  const publish = (title: string) =>
    publishScenarioFixture(creator, { ...validContent(), title: title + " " + suffix });

  const original = await publish("Original smoke timing");
  const older = await publicationTarget(original.id);
  const open = await submitReport(player, older);
  const updated = await republishScenario(creator, await saveDraftFixture(creator, original, {
    ...original.draft.content,
    title: "Revised smoke timing " + suffix,
    question: "How should you react as the smoke clears?",
  }));

  const held = await publish("Source under review");
  const target = await publicationTarget(held.id);
  const resolved = await submitReport(player, target, "incorrect_context");
  await rpc(operator.client, "resolve_scenario_report", {
    p_report_id: resolved.report.id,
    p_request_id: randomUUID(),
    p_expected_revision: 0,
    p_resolution: "addressed",
    p_operator_note: "Checked the recording against the round context.",
  });
  await setVisibility(operator, held.id, 0);

  const fresh = await publish("Report this smoke contest");
  return {
    fresh: {
      scenarioId: fresh.id,
      title: fresh.draft.content.title,
      currentVersion: fresh.publication.currentVersion,
      category: "Video unavailable",
    },
    open: {
      id: open.report.id,
      status: "open",
      scenarioId: original.id,
      reportedTitle: original.draft.content.title,
      reportedVersion: older.contentVersion,
      currentTitle: updated.draft.content.title,
      currentVersion: updated.publication.currentVersion,
    },
    resolved: {
      id: resolved.report.id,
      status: "resolved",
      scenarioId: held.id,
      title: held.draft.content.title,
      reportedVersion: target.contentVersion,
      currentVersion: held.publication.currentVersion,
      hidden: true,
    },
  };
}
