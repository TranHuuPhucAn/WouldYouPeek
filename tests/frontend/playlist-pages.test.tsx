import { account as identity, rpc } from "../supabase-boundary";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, it, expect, vi } from "vitest";
import DetailPage from "@/app/library/playlists/[playlistId]/page";
import LibraryPage from "@/app/library/playlists/page";
import PlayerPage from "@/app/library/players/[playerId]/page";
import CreatorPage from "@/app/creator/playlists/page";
import EditorPage from "@/app/creator/playlists/[id]/page";
import ReviewPage from "@/app/creator/playlists/[id]/review/page";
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
import { sessionSummary, viewer } from "./session-fixtures";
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
  vi.clearAllMocks();
  rpc("get_library_playlist").mockResolvedValue(detail());
  rpc("list_library_playlists").mockResolvedValue({
    playlists: [preview()],
    nextCursor: null,
  });
  rpc("list_creator_playlists").mockResolvedValue({
    playlists: [],
    nextCursor: null,
  });
  rpc("get_creator_playlist").mockResolvedValue(playlistSnapshot());
  rpc("list_creator_playlist_scenarios").mockResolvedValue({
    scenarios: [candidate()],
    nextCursor: null,
  });
  rpc("get_creator_playlist_review_preview").mockResolvedValue(reviewPreview());
  rpc("get_creator_profile").mockResolvedValue({
    displayName: "Coach",
    revision: 1,
  });
  rpc("get_library_player_counts").mockResolvedValue({
    scenarioCount: 1,
    playlistCount: 1,
  });
  rpc("get_library_player").mockResolvedValue(candidate().player);
  rpc("get_active_training_session").mockResolvedValue(null);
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
    expect(rpc("get_active_training_session")).not.toHaveBeenCalled();
  });
  it.each([1, 3])(
    "resumes the saved sequence with %i of 3 completed, even at final review",
    async (answeredCount) => {
      identity.mockResolvedValue(viewer);
      const saved = {
        playlist: playlistSession().playlist,
        mapsAndAgents: [],
        ...sessionSummary("review"),
        target: { kind: "playlist" as const, playlistId },
        answeredCount,
        totalCount: 3,
        description: "Saved sequence",
        replayAvailable: true,
        accessedAt: "2026-12-03T02:04:00Z",
      };
      rpc("get_scenario_history").mockResolvedValue({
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
    identity.mockResolvedValue(viewer);
    const session = playlistSession();
    const saved = {
      playlist: playlistSession().playlist,
      mapsAndAgents: [],
      ...sessionSummary("completed"),
      target: session.target,
      description: "Completed sequence",
      replayAvailable: true,
      accessedAt: "2026-12-03T02:04:00Z",
    };
    rpc("get_scenario_history").mockResolvedValue({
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
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: session.items[0].challenge.title }),
      ).toHaveFocus(),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("handles unavailable detail generically while preserving history navigation", async () => {
    identity.mockResolvedValue(viewer);
    rpc("get_library_playlist").mockResolvedValue({
      error: { message: "PLAYLIST_UNAVAILABLE" },
    });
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

    expect(rpc("list_library_previews")).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "aspas" })).toBeVisible();
    expect(rpc("get_active_training_session")).not.toHaveBeenCalled();
  });
  it("opens a playlist over the current collection without losing its search", async () => {
    identity.mockResolvedValue(viewer);
    rpc("get_scenario_history").mockResolvedValue({
      runs: [],
      scenarios: [],
      hasSessions: false,
    });
    render(
      await LibraryPage({
        searchParams: Promise.resolve({
          query: "aspas",
          progress: "completed",
        }),
      }),
    );
    fireEvent.click(screen.getByRole("link", { name: detail().title }));
    expect(
      await screen.findByRole("dialog", { name: "Playlist preview" }),
    ).toHaveTextContent(detail().description);
    const panel = within(screen.getByRole("dialog"));
    expect(panel.getByRole("link", { name: "TenZ" })).toHaveAttribute(
      "href",
      `/library/players/${candidate().player.id}?query=aspas&progress=completed&view=playlists`,
    );
    expect(window.location.pathname).toBe(`/library/playlists/${playlistId}`);
    expect(screen.getByRole("searchbox", { hidden: true })).toHaveValue(
      "aspas",
    );
    window.history.replaceState(null, "", "/");
  });
  it("keeps public results when saved-session lookup fails and real catalogue failure is visible", async () => {
    identity.mockResolvedValue(viewer);
    rpc("get_active_training_session").mockRejectedValue(new Error("offline"));
    const view = render(
      await LibraryPage({ searchParams: Promise.resolve({ query: "TenZ" }) }),
    );
    expect(screen.getByRole("link", { name: detail().title })).toBeVisible();
    expect(
      screen.getByRole("status", { name: "Saved session" }),
    ).toHaveTextContent("saved session couldn’t load");
    view.unmount();
    rpc("list_library_playlists").mockRejectedValue(new Error("offline"));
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
    identity.mockResolvedValue(viewer);
    await expect(CreatorPage()).rejects.toThrow("REDIRECT:/account");
    await expect(
      EditorPage({ params: Promise.resolve({ id: playlistId }) }),
    ).rejects.toThrow("REDIRECT:/account");
    await expect(
      ReviewPage({ params: Promise.resolve({ id: playlistId }) }),
    ).rejects.toThrow("REDIRECT:/account");
    expect(rpc("get_creator_playlist")).not.toHaveBeenCalled();
    identity.mockResolvedValue({
      ...viewer,
      role: "creator",
      capabilities: ["learn", "create"],
    });
    render(await ReviewPage({ params: Promise.resolve({ id: playlistId }) }));
    expect(
      screen.getByRole("button", { name: "Mark reviewed" }),
    ).toBeDisabled();
    expect(screen.getByText(/Playlist review · Revision 1/)).toBeVisible();
  });
});
