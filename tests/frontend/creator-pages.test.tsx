import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { requirePageAccount, requirePageCreator } from "@/app/protected-page";
import CreatorPage from "@/app/creator/page";
import CreatorVideosPage from "@/app/creator/videos/page";
import { listVideos } from "@/server/video/service";
import { videoList } from "./video-fixtures";
import EditorPage from "@/app/creator/scenarios/[id]/page";
import ReviewPage from "@/app/creator/scenarios/[id]/review/page";
import LibraryDetailPage from "@/app/library/[scenarioId]/page";
import { getCurrentAccount, requireVerifiedUser } from "@/server/auth/guards";
import * as creator from "@/server/creator/service";
import * as library from "@/server/library/service";
import { ApiError } from "@/server/http";
import { viewer } from "./session-fixtures";
import {
  creatorId,
  creatorSnapshot,
  creatorPreview,
  libraryEntry,
} from "./creator-fixtures";
vi.mock("server-only", () => ({}));
import { getDeploymentCapabilities } from "@/server/deployment/capabilities";
vi.mock("@/server/deployment/capabilities", () => ({
  getDeploymentCapabilities: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`REDIRECT:${path}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/server/auth/guards", () => ({
  requireVerifiedUser: vi.fn(),
  getCurrentAccount: vi.fn(),
}));
vi.mock("@/server/video/service", () => ({ listVideos: vi.fn() }));
vi.mock("@/server/creator/service", () => ({
  listOwnedScenarios: vi.fn(),
  findOwnedScenario: vi.fn(),
  getReviewPreview: vi.fn(),
}));
vi.mock("@/server/library/service", () => ({
  getLibrary: vi.fn(),
  getLibraryScenario: vi.fn(),
}));
vi.mock("@/components/creator/CreatorDashboard", () => ({
  CreatorDashboard: () => <div>Owned dashboard</div>,
}));
vi.mock("@/components/creator/ScenarioEditor", () => ({
  ScenarioEditor: () => <div>Owner editor</div>,
}));
vi.mock("@/components/library/ScenarioLibrary", () => ({
  ScenarioLibrary: () => <div>Published previews</div>,
}));
beforeEach(() => {
  vi.mocked(getDeploymentCapabilities)
    .mockReset()
    .mockResolvedValue({ sourceMode: "youtube-and-upload" });
  vi.mocked(getCurrentAccount).mockReset().mockResolvedValue(null);
  vi.mocked(listVideos).mockReset().mockResolvedValue(videoList());
  vi.mocked(requireVerifiedUser)
    .mockReset()
    .mockResolvedValue({
      ...viewer,
      role: "creator",
      capabilities: ["learn", "create"],
    });
  vi.mocked(creator.listOwnedScenarios)
    .mockReset()
    .mockResolvedValue({ scenarios: [], nextCursor: null });
  vi.mocked(creator.findOwnedScenario)
    .mockReset()
    .mockResolvedValue(creatorSnapshot());
  vi.mocked(creator.getReviewPreview)
    .mockReset()
    .mockResolvedValue(creatorPreview());
  vi.mocked(library.getLibrary)
    .mockReset()
    .mockResolvedValue({ scenarios: [], nextCursor: null });
  vi.mocked(library.getLibraryScenario)
    .mockReset()
    .mockResolvedValue(libraryEntry());
});
describe("server page authorization and safe load boundaries", () => {
  it("requires creator role for direct editor/review URLs but offers learner opt-in at creator home", async () => {
    vi.mocked(requireVerifiedUser).mockResolvedValue(viewer);
    render(await CreatorPage());
    expect(
      screen.getByRole("link", { name: "Account settings →" }),
    ).toHaveAttribute("href", "/account");
    expect(screen.getByRole("link", { name: "Get help" })).toHaveAttribute(
      "href",
      "/help",
    );
    expect(creator.listOwnedScenarios).not.toHaveBeenCalled();
    await expect(
      EditorPage({ params: Promise.resolve({ id: creatorId }) }),
    ).rejects.toThrow("REDIRECT:/account");
    await expect(
      ReviewPage({ params: Promise.resolve({ id: creatorId }) }),
    ).rejects.toThrow("REDIRECT:/account");
    expect(creator.findOwnedScenario).not.toHaveBeenCalled();
  });
  it("loads creator dashboard and saved owner editor under verified identity", async () => {
    render(await CreatorPage());
    expect(screen.getByText("Owned dashboard")).toBeInTheDocument();
    expect(creator.listOwnedScenarios).toHaveBeenCalledTimes(1);
    render(await EditorPage({ params: Promise.resolve({ id: creatorId }) }));
    expect(screen.getByText("Owner editor")).toBeInTheDocument();
    expect(creator.findOwnedScenario).toHaveBeenCalledWith(creatorId);
  });
  it.each(["SCENARIO_NOT_FOUND", "INVALID_REQUEST"] as const)(
    "maps %s drafts to a generic not-found",
    async (code) => {
      vi.mocked(creator.findOwnedScenario).mockRejectedValue(
        new ApiError(code, "Missing"),
      );
      await expect(
        EditorPage({ params: Promise.resolve({ id: creatorId }) }),
      ).rejects.toThrow("NOT_FOUND");
    },
  );
  it("does not disguise storage failures as missing content", async () => {
    vi.mocked(creator.findOwnedScenario).mockRejectedValue(
      new ApiError("STORAGE_UNAVAILABLE", "Storage down"),
    );
    await expect(
      EditorPage({ params: Promise.resolve({ id: creatorId }) }),
    ).rejects.toThrow("Storage down");
    vi.mocked(requireVerifiedUser).mockRejectedValue(
      new ApiError("STORAGE_UNAVAILABLE", "Auth unavailable"),
    );
    await expect(requirePageAccount("/creator")).rejects.toThrow(
      "Auth unavailable",
    );
  });
  it("never builds a partial preview for an incomplete saved draft", async () => {
    vi.mocked(creator.findOwnedScenario).mockResolvedValue(
      creatorSnapshot(false),
    );
    render(await ReviewPage({ params: Promise.resolve({ id: creatorId }) }));
    expect(
      screen.getByText("Complete the draft before review"),
    ).toBeInTheDocument();
    expect(creator.getReviewPreview).not.toHaveBeenCalled();
  });
  it("binds review preview to resource revision and recovers a concurrent change", async () => {
    vi.mocked(creator.getReviewPreview).mockRejectedValue(
      new ApiError("SCENARIO_CONFLICT", "Changed"),
    );
    render(await ReviewPage({ params: Promise.resolve({ id: creatorId }) }));
    expect(creator.getReviewPreview).toHaveBeenCalledWith(creatorId, 1);
    expect(screen.getByText(/saved draft changed while/)).toBeInTheDocument();
  });
  it("serves setup-only library detail and hides withdrawn/missing entries equally", async () => {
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
    vi.mocked(library.getLibraryScenario).mockRejectedValue(
      new ApiError("SCENARIO_UNAVAILABLE", "Unavailable"),
    );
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
      vi.mocked(getDeploymentCapabilities).mockResolvedValue({ sourceMode });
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
      expect(listVideos).not.toHaveBeenCalled();
    },
  );
  it("does not fetch recordings for learners", async () => {
    vi.mocked(requireVerifiedUser).mockResolvedValue(viewer);
    await expect(CreatorVideosPage()).rejects.toThrow();
    expect(listVideos).not.toHaveBeenCalled();
  });
});

it("does not request a review preview for an uploaded draft on a YouTube-only site", async () => {
  vi.mocked(getDeploymentCapabilities).mockResolvedValue({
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
  vi.mocked(creator.findOwnedScenario).mockResolvedValue(saved);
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
  expect(creator.getReviewPreview).not.toHaveBeenCalled();
});
