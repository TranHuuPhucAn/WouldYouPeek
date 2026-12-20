import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, it, expect, vi } from "vitest";
import DetailPage from "@/app/library/playlists/[playlistId]/page";
import LibraryPage from "@/app/library/playlists/page";
import PlayerPage from "@/app/library/players/[playerId]/page";
import CreatorPage from "@/app/creator/playlists/page";
import EditorPage from "@/app/creator/playlists/[id]/page";
import ReviewPage from "@/app/creator/playlists/[id]/review/page";
import * as publicService from "@/server/playlists/service";
import * as creatorService from "@/server/creator-playlists/service";
import { getCreatorProfile } from "@/server/account/creator-profile/service";
import { getCurrentAccount, requireVerifiedUser } from "@/server/auth/guards";
import { getActiveSessionSummary } from "@/server/training/service";
import { getPlayer, getPlayerCounts } from "@/server/players/service";
import { getLibrary } from "@/server/library/service";
import { ApiError } from "@/server/http";
import {
  detail,
  preview,
  candidate,
  playlistSession,
  playlistSnapshot,
  reviewPreview,
  playlistId,
  publicationId,
} from "./playlist-fixtures";
import { getScenarioHistory } from "@/server/training/history";
import { sessionSummary, viewer } from "./session-fixtures";
vi.mock("@/server/training/history", () => ({ getScenarioHistory: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`REDIRECT:${path}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/server/playlists/service", () => ({
  listPublishedPlaylists: vi.fn(),
  getPublishedPlaylist: vi.fn(),
}));
vi.mock("@/server/creator-playlists/service", () => ({
  listOwnedPlaylists: vi.fn(),
  findOwnedPlaylist: vi.fn(),
  listSelectableScenarios: vi.fn(),
  getPlaylistReviewPreview: vi.fn(),
}));
vi.mock("@/server/account/creator-profile/service", () => ({
  getCreatorProfile: vi.fn(),
}));
vi.mock("@/server/auth/guards", () => ({
  getCurrentAccount: vi.fn(),
  requireVerifiedUser: vi.fn(),
}));
vi.mock("@/server/training/service", () => ({
  getActiveSessionSummary: vi.fn(),
}));
vi.mock("@/server/players/service", () => ({
  getPlayerCounts: vi.fn(),
  getPlayer: vi.fn(),
}));
vi.mock("@/server/library/service", () => ({ getLibrary: vi.fn() }));
vi.mock("@/components/creator/PlaylistDashboard", () => ({
  PlaylistDashboard: () => <p>Owner dashboard</p>,
}));
vi.mock("@/components/creator/PlaylistEditor", () => ({
  PlaylistEditor: () => <p>Owner editor</p>,
}));
vi.mock("@/components/creator/PlaylistReview", () => ({
  PlaylistReview: ({
    initialPreview,
    initialError,
  }: {
    initialPreview: unknown;
    initialError?: string;
  }) => (
    <p>
      {initialError ??
        (initialPreview ? "Saved metadata review" : "Readiness blockers")}
    </p>
  ),
}));
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getCurrentAccount).mockResolvedValue(null);
  vi.mocked(requireVerifiedUser).mockResolvedValue({
    ...viewer,
    role: "creator",
    capabilities: ["learn", "create"],
  });
  vi.mocked(publicService.getPublishedPlaylist).mockResolvedValue(detail());
  vi.mocked(publicService.listPublishedPlaylists).mockResolvedValue({
    playlists: [preview()],
    nextCursor: null,
  });
  vi.mocked(creatorService.listOwnedPlaylists).mockResolvedValue({
    playlists: [],
    nextCursor: null,
  });
  vi.mocked(creatorService.findOwnedPlaylist).mockResolvedValue(
    playlistSnapshot(),
  );
  vi.mocked(creatorService.listSelectableScenarios).mockResolvedValue({
    scenarios: [candidate()],
    nextCursor: null,
  });
  vi.mocked(creatorService.getPlaylistReviewPreview).mockResolvedValue(
    reviewPreview(),
  );
  vi.mocked(getCreatorProfile).mockResolvedValue({
    displayName: "Coach",
    revision: 1,
  });
  vi.mocked(getPlayerCounts).mockResolvedValue({
    scenarioCount: 1,
    playlistCount: 1,
  });
  vi.mocked(getPlayer).mockResolvedValue(candidate().player);
  vi.mocked(getActiveSessionSummary).mockResolvedValue(null);
});
describe("playlist server pages", () => {
  it("provides guests metadata-only detail and exact sign-in return without a video player or answer", async () => {
    const rendered = render(
      await DetailPage({ params: Promise.resolve({ playlistId }) }),
    );
    const panel = within(
      screen.getByRole("dialog", { name: "Playlist preview" }),
    );
    expect(panel.getByRole("heading", { name: detail().title })).toBeVisible();
    expect(panel.getByRole("link", { name: "aspas" })).toBeVisible();
    expect(panel.getByText(detail().description)).toBeVisible();
    const sequence = within(panel.getByRole("list", { name: "Play order" }));
    const rows = sequence.getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Decision 1");
    expect(rows[0]).toHaveTextContent("TenZ · Bind · Clove");
    expect(rows[0]).toHaveTextContent(
      "Taking space · YouTube · Creator-authored analysis",
    );
    expect(rows[1]).toHaveTextContent("Decision 2");
    expect(rows[1]).toHaveTextContent("aspas");
    expect(sequence.queryByRole("link")).toBeNull();
    expect(sequence.queryByRole("button")).toBeNull();
    expect(
      panel.getByRole("link", { name: "Sign in to start" }),
    ).toHaveAttribute(
      "href",
      `/sign-in?returnTo=${encodeURIComponent(`/library/playlists/${playlistId}`)}`,
    );
    expect(rendered.container.querySelector("iframe,video")).toBeNull();
    expect(rendered.container).not.toHaveTextContent(publicationId);
    expect(getActiveSessionSummary).not.toHaveBeenCalled();
  });
  it.each([1, 3])(
    "resumes the saved sequence with %i of 3 completed, even at final review",
    async (answeredCount) => {
      vi.mocked(getCurrentAccount).mockResolvedValue(viewer);
      const saved = {
        ...sessionSummary("review"),
        target: { kind: "playlist" as const, playlistId },
        answeredCount,
        totalCount: 3,
        description: "Saved sequence",
        replayAvailable: true,
        accessedAt: "2026-12-03T02:04:00Z",
      };
      vi.mocked(getScenarioHistory).mockResolvedValue({
        runs: [saved],
        hasSessions: true,
        scenarios: [],
      });
      render(await DetailPage({ params: Promise.resolve({ playlistId }) }));
      const panel = within(
        screen.getByRole("dialog", { name: "Playlist preview" }),
      );
      expect(
        panel.getByText(`${answeredCount} of 3 scenarios completed`),
      ).toBeVisible();
      expect(
        panel.getByRole("link", { name: "Resume playlist" }),
      ).toHaveAttribute("href", `/play/${saved.id}`);
      expect(panel.queryByRole("progressbar")).toBeNull();
      expect(panel.queryByRole("button", { name: /Start|Replay/ })).toBeNull();
    },
  );
  it("opens Setup with one Replay action for a finished playlist", async () => {
    vi.mocked(getCurrentAccount).mockResolvedValue(viewer);
    const session = playlistSession();
    const saved = {
      ...sessionSummary("completed"),
      target: session.target,
      description: "Completed sequence",
      replayAvailable: true,
      accessedAt: "2026-12-03T02:04:00Z",
    };
    vi.mocked(getScenarioHistory).mockResolvedValue({
      runs: [saved],
      hasSessions: true,
      scenarios: [],
    });
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json({ session, created: true, replayed: false }),
        ),
    );
    render(await DetailPage({ params: Promise.resolve({ playlistId }) }));
    fireEvent.click(screen.getByRole("button", { name: "Replay playlist" }));
    expect(
      await screen.findByRole("heading", {
        name: session.items[0].challenge.title,
      }),
    ).toHaveFocus();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("handles unavailable detail generically while preserving history navigation", async () => {
    vi.mocked(getCurrentAccount).mockResolvedValue(viewer);
    vi.mocked(publicService.getPublishedPlaylist).mockRejectedValue(
      new ApiError("PLAYLIST_UNAVAILABLE", "Unavailable"),
    );
    render(await DetailPage({ params: Promise.resolve({ playlistId }) }));
    expect(
      screen.getByRole("heading", { name: "This playlist is unavailable." }),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "View saved sessions" }),
    ).toHaveAttribute("href", "/history");
  });
  it("filters exact player without trimming mixed playlist contents and avoids guest private reads", async () => {
    render(
      await PlayerPage({
        params: Promise.resolve({ playerId: candidate().player.id }),
        searchParams: Promise.resolve({ view: "playlists" }),
      }),
    );
    expect(publicService.listPublishedPlaylists).toHaveBeenCalledWith({
      playerId: candidate().player.id,
    });
    expect(getLibrary).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "aspas" })).toBeVisible();
    expect(getActiveSessionSummary).not.toHaveBeenCalled();
  });
  it("opens a playlist over the current collection without losing its search", async () => {
    render(
      await LibraryPage({ searchParams: Promise.resolve({ query: "aspas" }) }),
    );
    fireEvent.click(screen.getByRole("link", { name: detail().title }));
    expect(
      await screen.findByRole("dialog", { name: "Playlist preview" }),
    ).toHaveTextContent(detail().description);
    expect(window.location.pathname).toBe(`/library/playlists/${playlistId}`);
    expect(screen.getByRole("searchbox", { hidden: true })).toHaveValue(
      "aspas",
    );
    window.history.replaceState(null, "", "/");
  });
  it("keeps public results when saved-session lookup fails and real catalogue failure is visible", async () => {
    vi.mocked(getCurrentAccount).mockResolvedValue(viewer);
    vi.mocked(getActiveSessionSummary).mockRejectedValue(new Error("offline"));
    const view = render(
      await LibraryPage({ searchParams: Promise.resolve({ query: "TenZ" }) }),
    );
    expect(screen.getByRole("link", { name: detail().title })).toBeVisible();
    expect(
      screen.getByRole("status", { name: "Saved session" }),
    ).toHaveTextContent("saved session couldn’t load");
    view.unmount();
    vi.mocked(publicService.listPublishedPlaylists).mockRejectedValue(
      new Error("offline"),
    );
    render(
      await LibraryPage({
        searchParams: Promise.resolve({ query: "side lane" }),
      }),
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Playlists couldn’t load",
    );
    expect(screen.getByRole("searchbox")).toHaveValue("side lane");
    expect(
      screen.getByRole("link", { name: "Retry playlists" }),
    ).toHaveAttribute("href", "/library/playlists?query=side%20lane");
    expect(screen.getByRole("link", { name: "Scenarios" })).toHaveAttribute(
      "href",
      "/library?query=side%20lane",
    );
  });
  it("guards every owner route before querying private data and loads saved revision for creators", async () => {
    vi.mocked(requireVerifiedUser).mockResolvedValue(viewer);
    await expect(CreatorPage()).rejects.toThrow("REDIRECT:/account");
    await expect(
      EditorPage({ params: Promise.resolve({ id: playlistId }) }),
    ).rejects.toThrow("REDIRECT:/account");
    await expect(
      ReviewPage({ params: Promise.resolve({ id: playlistId }) }),
    ).rejects.toThrow("REDIRECT:/account");
    expect(creatorService.findOwnedPlaylist).not.toHaveBeenCalled();
    vi.mocked(requireVerifiedUser).mockResolvedValue({
      ...viewer,
      role: "creator",
      capabilities: ["learn", "create"],
    });
    render(await ReviewPage({ params: Promise.resolve({ id: playlistId }) }));
    expect(screen.getByText("Saved metadata review")).toBeVisible();
    expect(creatorService.getPlaylistReviewPreview).toHaveBeenCalledWith(
      playlistId,
      1,
    );
  });
});
