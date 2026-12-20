import { account as identity, rpc } from "../supabase-boundary";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { requirePageAccount } from "@/app/protected-page";
import CreatorPage from "@/app/creator/page";
import CreatorVideosPage from "@/app/creator/videos/page";
import { videoList } from "./video-fixtures";
import EditorPage from "@/app/creator/scenarios/[id]/page";
import ReviewPage from "@/app/creator/scenarios/[id]/review/page";
import LibraryDetailPage from "@/app/library/[scenarioId]/page";
import { viewer } from "./session-fixtures";
import {
  creatorId,
  creatorSnapshot,
  creatorPreview,
  libraryEntry,
} from "./creator-fixtures";
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`REDIRECT:${path}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  useRouter: () => ({ push: vi.fn() }),
}));
beforeEach(() => {
  rpc("get_application_capabilities")
    .mockReset()
    .mockResolvedValue({ sourceMode: "youtube-and-upload" });
  rpc("list_creator_videos").mockReset().mockResolvedValue(videoList());
  identity.mockReset().mockResolvedValue({
    ...viewer,
    role: "creator",
    capabilities: ["learn", "create"],
  });
  rpc("list_creator_scenarios")
    .mockReset()
    .mockResolvedValue({ scenarios: [], nextCursor: null });
  rpc("get_creator_scenario").mockReset().mockResolvedValue(creatorSnapshot());
  rpc("get_creator_review_preview")
    .mockReset()
    .mockResolvedValue(creatorPreview());
  rpc("list_library_previews")
    .mockReset()
    .mockResolvedValue({ scenarios: [], nextCursor: null });
  rpc("get_library_preview").mockReset().mockResolvedValue(libraryEntry());
});
describe("server page authorization and safe load boundaries", () => {
  it("requires creator role for direct editor/review URLs but offers learner opt-in at creator home", async () => {
    identity.mockResolvedValue(viewer);
    render(await CreatorPage());
    expect(
      screen.getByRole("link", { name: "Account settings →" }),
    ).toHaveAttribute("href", "/account");
    expect(screen.getByRole("link", { name: "Get help" })).toHaveAttribute(
      "href",
      "/help",
    );
    expect(rpc("list_creator_scenarios")).not.toHaveBeenCalled();
    await expect(
      EditorPage({ params: Promise.resolve({ id: creatorId }) }),
    ).rejects.toThrow("REDIRECT:/account");
    await expect(
      ReviewPage({ params: Promise.resolve({ id: creatorId }) }),
    ).rejects.toThrow("REDIRECT:/account");
    expect(rpc("get_creator_scenario")).not.toHaveBeenCalled();
  });
  it("loads creator dashboard and saved owner editor under verified identity", async () => {
    render(await CreatorPage());
    expect(
      screen.getByRole("heading", { name: "Creator Studio" }),
    ).toBeVisible();
    expect(rpc("list_creator_scenarios")).toHaveBeenCalledTimes(1);
    render(await EditorPage({ params: Promise.resolve({ id: creatorId }) }));
    expect(screen.getByRole("button", { name: "Save draft" })).toBeVisible();
  });
  it.each(["SCENARIO_NOT_FOUND", "INVALID_REQUEST"] as const)(
    "maps %s drafts to a generic not-found",
    async (code) => {
      rpc("get_creator_scenario").mockResolvedValue({
        error: { message: code },
      });
      await expect(
        EditorPage({ params: Promise.resolve({ id: creatorId }) }),
      ).rejects.toThrow("NOT_FOUND");
    },
  );
  it("does not disguise storage failures as missing content", async () => {
    rpc("get_creator_scenario").mockResolvedValue({
      error: { message: "STORAGE_UNAVAILABLE" },
    });
    await expect(
      EditorPage({ params: Promise.resolve({ id: creatorId }) }),
    ).rejects.toThrow("temporarily unavailable");
    identity.mockRejectedValue(new Error("Auth unavailable"));
    await expect(requirePageAccount("/creator")).rejects.toThrow(
      "Account services",
    );
  });
  it("never builds a partial preview for an incomplete saved draft", async () => {
    rpc("get_creator_scenario").mockResolvedValue(creatorSnapshot(false));
    render(await ReviewPage({ params: Promise.resolve({ id: creatorId }) }));
    expect(
      screen.getByText("Complete the draft before review"),
    ).toBeInTheDocument();
    expect(rpc("get_creator_review_preview")).not.toHaveBeenCalled();
  });
  it("binds review preview to resource revision and recovers a concurrent change", async () => {
    rpc("get_creator_review_preview").mockResolvedValue({
      error: { message: "SCENARIO_CONFLICT" },
    });
    render(await ReviewPage({ params: Promise.resolve({ id: creatorId }) }));

    expect(screen.getByText(/saved draft changed while/)).toBeInTheDocument();
  });
  it("serves setup-only library detail and hides withdrawn/missing entries equally", async () => {
    identity.mockResolvedValue(null);
    const preview = render(
      await LibraryDetailPage({
        params: Promise.resolve({ scenarioId: creatorId }),
      }),
    );
    expect(
      screen.getByRole("link", { name: "Sign in to start" }),
    ).toBeVisible();
    expect(
      screen.queryByText(creatorSnapshot().draft.content.outcomeText),
    ).not.toBeInTheDocument();
    rpc("get_library_preview").mockResolvedValue({
      error: { message: "SCENARIO_UNAVAILABLE" },
    });
    preview.unmount();
    render(
      await LibraryDetailPage({
        params: Promise.resolve({ scenarioId: creatorId }),
      }),
    );
    expect(
      screen.getByRole("heading", { name: "This scenario isn’t available." }),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Browse scenarios" }),
    ).toHaveAttribute("href", "/library");
    expect(screen.queryByRole("link", { name: "View history" })).toBeNull();
  });
});

describe("private creator recording page", () => {
  it.each(["youtube-only", "youtube-and-upload"] as const)(
    "shows the Videos placeholder without loading private recordings in %s mode",
    async (sourceMode) => {
      rpc("get_application_capabilities").mockResolvedValue({ sourceMode });
      render(await CreatorVideosPage());
      expect(
        screen.getByRole("heading", { name: "Coming soon" }),
      ).toBeVisible();
      expect(screen.getByText(/YouTube/)).toBeVisible();
      expect(
        screen.getByRole("link", { name: "Videos", current: "page" }),
      ).toHaveAttribute("href", "/creator/videos");
      expect(
        screen.queryByRole("button", { name: /upload|delete|remove|manage/i }),
      ).not.toBeInTheDocument();
      expect(rpc("list_creator_videos")).not.toHaveBeenCalled();
    },
  );
  it("does not fetch recordings for learners", async () => {
    identity.mockResolvedValue(viewer);
    await expect(CreatorVideosPage()).rejects.toThrow();
    expect(rpc("list_creator_videos")).not.toHaveBeenCalled();
  });
});

it("does not request a review preview for an uploaded draft on a YouTube-only site", async () => {
  rpc("get_application_capabilities").mockResolvedValue({
    sourceMode: "youtube-only",
  });
  const saved = creatorSnapshot(true, true);
  saved.publication = {
    ...saved.publication,
    state: "published",
    currentVersion: "creator-1",
    hasUnpublishedChanges: true,
    publishedAt: saved.updatedAt,
  };
  const { url: _url, ...attribution } = saved.draft.content.source as Extract<
    typeof saved.draft.content.source,
    { url: string }
  >;
  saved.draft.content.source = {
    ...attribution,
    kind: "uploaded",
    assetId: creatorId,
    creditUrl: "",
  };
  rpc("get_creator_scenario").mockResolvedValue(saved);
  render(await ReviewPage({ params: Promise.resolve({ id: creatorId }) }));
  expect(
    screen.getByRole("heading", {
      name: "Replace this recording to continue.",
    }),
  ).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Unpublish scenario" }),
  ).toBeEnabled();
  expect(screen.getByRole("button", { name: "Publish update" })).toBeDisabled();
  expect(rpc("get_creator_review_preview")).not.toHaveBeenCalled();
});
