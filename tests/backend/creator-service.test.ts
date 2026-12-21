import { beforeEach, describe, expect, it } from "vitest";
import {
  creatorAccount,
  signInCreator,
  rpc,
  account,
} from "../supabase-boundary";
import * as service from "@/server/creator/service";

import {
  creatorSnapshot,
  creatorScenarioId,
  creatorReviewId,
  validCreatorContent,
  checkedReview,
} from "./helpers/creator";
import { requestId } from "./helpers/session";
beforeEach(signInCreator);
describe("creator service use cases", () => {
  it("requires creator authorization before any persistence", async () => {
    account.mockResolvedValue({
      ...creatorAccount,
      role: "learner",
      capabilities: ["learn"],
    });
    for (const operation of [
      () => service.createDraft({ requestId }),
      () => service.findOwnedScenario(creatorScenarioId),
      () => service.saveDraft(creatorScenarioId, {}),
      () => service.getReviewPreview(creatorScenarioId, 1),
      () => service.recordReview(creatorScenarioId, {}),
      () => service.publishScenario(creatorScenarioId, {}),
      () => service.unpublishScenario(creatorScenarioId, {}),
    ])
      await expect(operation()).rejects.toMatchObject({
        code: "CREATOR_REQUIRED",
      });
    expect(rpc("create_creator_scenario")).not.toHaveBeenCalled();
    expect(rpc("get_creator_scenario")).not.toHaveBeenCalled();
  });
  it("creates complete YouTube drafts with manual credit and rejects incomplete submissions", async () => {
    const content = validCreatorContent();
    content.source.publishedDate = "";
    const scenario = creatorSnapshot();
    scenario.draft.content = content;
    rpc("create_populated_scenario").mockResolvedValue({
      scenario,
      replayed: false,
      publishedVersion: null,
    });
    expect(
      (await service.createDraft({ requestId, content })).scenario.draft
        .content,
    ).toEqual(content);

    await expect(
      service.createDraft({ requestId, content: { ...content, title: "" } }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(rpc("create_populated_scenario")).toHaveBeenCalledTimes(1);
  });
  it("validates and projects every mutation response", async () => {
    const result = {
      scenario: creatorSnapshot(),
      replayed: false,
      publishedVersion: null,
    };
    for (const name of [
      "create_creator_scenario",
      "save_creator_scenario",
      "review_creator_scenario",
      "publish_creator_scenario",
      "unpublish_creator_scenario",
    ] as const)
      rpc(name).mockResolvedValue(result);
    expect(await service.createDraft({ requestId })).toEqual(result);
    expect(
      await service.saveDraft(creatorScenarioId, {
        requestId,
        expectedRevision: 1,
        content: validCreatorContent(),
      }),
    ).toEqual(result);
    expect(
      await service.recordReview(creatorScenarioId, {
        requestId,
        expectedRevision: 1,
        checklist: checkedReview(),
      }),
    ).toEqual(result);
    expect(
      await service.publishScenario(creatorScenarioId, {
        requestId,
        expectedRevision: 1,
        reviewId: creatorReviewId,
      }),
    ).toEqual(result);
    expect(
      await service.unpublishScenario(creatorScenarioId, {
        requestId,
        expectedRevision: 1,
      }),
    ).toEqual(result);
    rpc("save_creator_scenario").mockResolvedValue({
      ...result,
      scenario: { ...result.scenario, id: creatorReviewId },
    });
    await expect(
      service.saveDraft(creatorScenarioId, {
        requestId,
        expectedRevision: 1,
        content: validCreatorContent(),
      }),
    ).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
  });
  it("preserves missing, conflict and unavailable distinctions", async () => {
    rpc("get_creator_scenario").mockResolvedValue(null);
    await expect(
      service.findOwnedScenario(creatorScenarioId),
    ).rejects.toMatchObject({ code: "SCENARIO_NOT_FOUND" });
    rpc("publish_creator_scenario").mockResolvedValue({
      error: { message: "SCENARIO_CONFLICT" },
    });
    await expect(
      service.publishScenario(creatorScenarioId, {
        requestId,
        expectedRevision: 1,
        reviewId: creatorReviewId,
      }),
    ).rejects.toMatchObject({ code: "SCENARIO_CONFLICT" });
  });
  it("lists withdrawn drafts and rejects unknown filters and oversized searches", async () => {
    rpc("list_creator_scenarios").mockResolvedValue({
      scenarios: [],
      nextCursor: null,
    });
    expect(await service.listOwnedScenarios(null, "withdrawn")).toEqual({
      scenarios: [],
      nextCursor: null,
    });

    await expect(
      service.listOwnedScenarios(null, "all", "a".repeat(121)),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    await expect(
      service.listOwnedScenarios(null, "anything"),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
  });
});
