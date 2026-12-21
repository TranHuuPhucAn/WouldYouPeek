import { beforeEach, describe, expect, it } from "vitest";
import { signInCreator, rpc } from "../supabase-boundary";
import * as collection from "@/app/api/creator/scenarios/route";
import * as item from "@/app/api/creator/scenarios/[id]/route";
import * as review from "@/app/api/creator/scenarios/[id]/review/route";
import { POST as publish } from "@/app/api/creator/scenarios/[id]/publish/route";
import { POST as unpublish } from "@/app/api/creator/scenarios/[id]/unpublish/route";
import {
  readLimitedJsonBody,
  safeErrorDetails,
  errorResponse,
} from "@/server/http";
import {
  creatorScenarioId,
  creatorSnapshot,
  checkedReview,
  creatorReviewId,
  validCreatorContent,
} from "./helpers/creator";
import { requestId, snapshot } from "./helpers/session";
const origin = "http://127.0.0.1:3000";
const context = { params: Promise.resolve({ id: creatorScenarioId }) };
function request(
  body: unknown = { requestId },
  method = "POST",
  from = origin,
) {
  return new Request(`${origin}/api/creator/scenarios`, {
    method,
    headers: { origin: from, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
beforeEach(signInCreator);
describe("creator routes and safe HTTP boundaries", () => {
  it("returns the saved revision without caching each draft mutation", async () => {
    const base = { requestId, expectedRevision: 1 };
    for (const [handler, name, input] of [
      [collection.POST, "create_creator_scenario", { requestId }],
      [
        item.PUT,
        "save_creator_scenario",
        { ...base, content: validCreatorContent() },
      ],
      [
        review.POST,
        "review_creator_scenario",
        { ...base, checklist: checkedReview() },
      ],
      [
        publish,
        "publish_creator_scenario",
        { ...base, reviewId: creatorReviewId },
      ],
      [unpublish, "unpublish_creator_scenario", base],
    ] as const) {
      const receipt = {
        scenario: creatorSnapshot(),
        replayed: false,
        publishedVersion: null,
      };
      rpc(name).mockResolvedValueOnce(receipt);
      const response = await handler(request(input), context);
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(await response.json()).toEqual(receipt);
    }
  });
  it("requires same origin before mutations and bounds actual UTF8 bytes", async () => {
    expect(
      (await collection.POST(request({}, "POST", "https://elsewhere.example")))
        .status,
    ).toBe(400);
    expect(rpc("create_creator_scenario")).not.toHaveBeenCalled();
    const large = request({ text: "🎯".repeat(20_000) });
    expect((await collection.POST(large)).status).toBe(413);
    const lying = new Request(`${origin}/api`, {
      method: "POST",
      headers: { "Content-Length": "1" },
      body: JSON.stringify({ value: "a".repeat(100) }),
    });
    await expect(readLimitedJsonBody(lying, 20)).rejects.toMatchObject({
      code: "PAYLOAD_TOO_LARGE",
    });
    await expect(
      readLimitedJsonBody(
        new Request(`${origin}/api`, { method: "POST", body: "{" }),
      ),
    ).rejects.toMatchObject({ code: "INVALID_JSON" });
  });
  it("rejects unsupported query keys and passes resource revision", async () => {
    expect(
      (await collection.GET(new Request(`${origin}/api?ownerId=other`))).status,
    ).toBe(400);
    expect(
      (
        await collection.GET(
          new Request(`${origin}/api?status=all&status=published`),
        )
      ).status,
    ).toBe(400);
    const results = { scenarios: [], nextCursor: null };
    rpc("list_creator_scenarios").mockImplementation(({ p_query, p_status }) =>
      p_query === "retake" && p_status === "published"
        ? results
        : { error: { message: "INVALID_REQUEST" } },
    );
    const listing = await collection.GET(
      new Request(`${origin}/api?status=published&query=retake`),
    );
    expect(await listing.json()).toEqual(results);
    rpc("get_creator_scenario").mockResolvedValue(creatorSnapshot());
    expect(await (await item.GET(new Request(origin), context)).json()).toEqual(
      creatorSnapshot(),
    );
    rpc("get_creator_review_preview").mockImplementation(
      ({ p_scenario_id, p_revision }) => ({
        error: {
          message:
            p_scenario_id === creatorScenarioId && p_revision === 3
              ? "SCENARIO_CONFLICT"
              : "INVALID_REQUEST",
        },
      }),
    );
    expect(
      (await review.GET(new Request(`${origin}/api?revision=3`), context))
        .status,
    ).toBe(409);
  });
  it("exposes only code-matched safe error details", async () => {
    const active = snapshot();
    const summary = {
      ...active,
      answeredCount: 0,
      totalCount: 3,
      email: "private@example.test",
    };
    const details = safeErrorDetails("ACTIVE_SESSION_EXISTS", {
      activeSession: summary,
    });
    expect(details).toMatchObject({
      activeSession: { id: active.id, target: { kind: "demo" } },
    });
    expect(JSON.stringify(details)).not.toContain("email");
    expect(JSON.stringify(details)).not.toContain("items");
    expect(
      safeErrorDetails("INTERNAL_ERROR", { activeSession: summary }),
    ).toBeUndefined();
    expect(
      safeErrorDetails("DRAFT_NOT_READY", {
        issues: [
          {
            path: "title",
            code: "REQUIRED",
            message: "Add a title",
            secret: true,
          },
        ],
      }),
    ).toEqual({
      issues: [{ path: "title", code: "REQUIRED", message: "Add a title" }],
    });
    rpc("create_creator_scenario").mockResolvedValue({
      error: {
        message: "DRAFT_NOT_READY",
        details: JSON.stringify({
          issues: [{ path: "title", code: "REQUIRED", message: "Add a title" }],
        }),
      },
    });
    const response = await collection.POST(request());
    expect(response.status).toBe(422);
    expect(await response.json()).toHaveProperty("error.details.issues");
    expect(
      await errorResponse(new Error("password=secret")).text(),
    ).not.toContain("secret");
  });
});
