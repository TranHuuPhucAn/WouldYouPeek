import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { PlaylistLibrary } from "@/components/library/PlaylistLibrary";
import { PlaylistDashboard } from "@/components/creator/PlaylistDashboard";
import { SessionHistory } from "@/components/sessions/SessionHistory";
import { PlaylistCard } from "@/components/library/PlaylistCard";
import * as ownerApi from "@/lib/client/creator-playlist-api";
import {
  preview,
  playlistSnapshot,
  playlistSession,
  candidate,
  playlistId,
} from "./playlist-fixtures";
const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/client/creator-playlist-api", () => ({
  listCreatorPlaylists: vi.fn(),
  createCreatorPlaylist: vi.fn(),
}));
vi.mock("@/components/auth/AuthStateSync", () => ({
  invalidateAccountView: () =>
    window.dispatchEvent(new Event("wyp:identity-invalidated")),
}));
const fetcher = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.clearAllMocks();
  fetcher.mockReset();
  vi.stubGlobal("fetch", fetcher);
});
afterEach(() => vi.unstubAllGlobals());
describe("playlist discovery and owner dashboard", () => {
  it("keeps a blocked publication and its incomplete replacement visible through a failed search", async () => {
    const draft = playlistSnapshot(1);
    const item = {
      id: draft.id,
      title: draft.draft.content.title,
      createdAt: draft.draft.savedAt,
      savedAt: draft.draft.savedAt,
      updatedAt: "2026-12-01T00:00:00Z",
      revision: 5,
      draftRevision: 2,
      canReview: false,
      reviewed: false,
      itemCount: 1,
      publication: {
        ...draft.publication,
        state: "published" as const,
        availability: "blocked" as const,
        publishedAt: draft.draft.savedAt,
        currentVersion: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        issues: [
          {
            path: "items.0",
            code: "SCENARIO_UNAVAILABLE",
            message: "Unavailable",
          },
        ],
      },
    };
    const initial = { playlists: [item], nextCursor: "more" };
    vi.mocked(ownerApi.listCreatorPlaylists)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ playlists: [], nextCursor: null })
      .mockResolvedValueOnce(initial);
    render(<PlaylistDashboard creatorId="owner" initial={initial} />);
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "Unknown" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Published" }));
    await screen.findByRole("alert");
    const table = screen.getByRole("table", { name: "Your playlists" });
    for (const status of [
      "Published",
      "Incomplete",
      "Unpublished changes",
      "Needs attention",
      "1 item",
      "Draft 2",
    ])
      expect(table).toHaveTextContent(status);
    expect(table.querySelector("time")).toHaveAttribute(
      "datetime",
      item.savedAt,
    );
    fireEvent.click(screen.getByRole("button", { name: "Retry loading" }));
    await screen.findByText("No matching playlists.");
    expect(screen.getByRole("searchbox")).toHaveValue("Unknown");
    expect(
      screen.getByRole("button", { name: "Published", pressed: true }),
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(await screen.findByRole("link", { name: item.title })).toBeVisible();
    expect(screen.getByRole("searchbox")).toHaveValue("");
  });
  it("supports standalone and grouped Playlist headings", () => {
    const playlist = preview();
    const view = render(<PlaylistCard playlist={playlist} />);
    expect(
      screen.getByRole("heading", { level: 2, name: playlist.title }),
    ).toBeVisible();
    view.rerender(
      <PlaylistCard playlist={playlist} headingLevel={3} prefetch={false} />,
    );
    expect(
      screen.getByRole("heading", { level: 3, name: playlist.title }),
    ).toBeVisible();
    expect(screen.queryByRole("heading", { level: 2 })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: playlist.title })).toHaveAttribute(
      "href",
      `/library/playlists/${playlist.id}`,
    );
    expect(screen.getByText(`By ${playlist.credit.displayName}`)).toBeVisible();
  });
  it("keeps a mixed collection complete through an exact player filter and deduplicates pagination", async () => {
    const item = preview();
    const next = {
      ...item,
      id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      title: "Next collection",
    };
    fetcher.mockResolvedValueOnce(
      Response.json({
        playlists: [item, next],
        nextCursor: null,
      }),
    );
    render(
      <PlaylistLibrary
        initial={{ playlists: [item], nextCursor: "second" }}
        playerId={candidate().player.id}
      />,
    );
    expect(screen.getByRole("link", { name: "aspas" })).toHaveAttribute(
      "href",
      `/library/players/${candidate(1).player.id}?view=playlists`,
    );
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Load more playlists" }),
    );
    await screen.findByRole("link", { name: "Next collection" });
    expect(screen.getAllByRole("link", { name: item.title })).toHaveLength(1);
    const url = new URL(String(fetcher.mock.calls[0][0]), location.href);
    expect(url.searchParams.get("playerId")).toBe(candidate().player.id);
    expect(url.searchParams.get("cursor")).toBe("second");
  });
  it("shows three player links and a remaining count without shortening the title or decision count", () => {
    const playlist = {
      ...preview(),
      title:
        "Taking space together while defending the last seconds of a retake",
      itemCount: 6,
      players: ["Aster", "Beryl", "Cedar", "Dawn", "Ember"].map(
        (displayName) => ({
          id: displayName,
          displayName,
        }),
      ),
    };
    render(
      <PlaylistLibrary initial={{ playlists: [playlist], nextCursor: null }} />,
    );
    expect(
      screen.getByRole("heading", { name: playlist.title, level: 3 }),
    ).toBeVisible();
    expect(screen.getByText("6 decisions")).toBeVisible();
    for (const name of ["Aster", "Beryl", "Cedar"])
      expect(screen.getByRole("link", { name })).toHaveAttribute(
        "href",
        `/library/players/${name}?view=playlists`,
      );
    expect(screen.queryByRole("link", { name: "Dawn" })).toBeNull();
    expect(screen.getByText("+2 more")).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Open playlist →" }),
    ).toHaveAttribute("href", `/library/playlists/${playlist.id}`);
  });
  it("adds distinct playlists to one row and focuses the first new title after retry", async () => {
    const first = preview();
    const next = {
      ...first,
      id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      title: "Holding mid",
      progress: "completed",
    };
    fetcher
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(
        Response.json({ playlists: [first, next], nextCursor: null }),
      );
    render(
      <PlaylistLibrary
        progress="completed"
        initial={{ playlists: [first], nextCursor: "second" }}
        query="TenZ"
      />,
    );
    const row = screen.getByRole("region", { name: "Playlists" });
    fireEvent.click(screen.getByRole("button", { name: "Next playlist" }));
    const retry = await screen.findByRole("button", {
      name: "Retry loading playlists",
    });
    expect(row).toHaveTextContent(first.title);
    retry.focus();
    fireEvent.click(retry);
    expect(await screen.findByRole("link", { name: next.title })).toHaveFocus();
    expect(screen.getAllByRole("link", { name: first.title })).toHaveLength(1);
    expect(row).toHaveTextContent(next.title);
    expect(
      screen.getByRole("link", { name: next.title }),
    ).toHaveAccessibleDescription("Completed");
    const url = new URL(String(fetcher.mock.calls[1][0]), location.href);
    expect(url.searchParams.get("progress")).toBe("completed");
    expect(url.searchParams.get("query")).toBe("TenZ");
  });
  it("retains results after a failed page and aborts the retry on unmount", async () => {
    fetcher
      .mockRejectedValueOnce(new Error("offline"))
      .mockImplementationOnce(() => new Promise(() => {}));
    const view = render(
      <PlaylistLibrary
        initial={{ playlists: [preview()], nextCursor: "second" }}
        query="TenZ"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Next playlist" }));
    const retry = await screen.findByRole("button", {
      name: "Retry loading playlists",
    });
    retry.focus();
    fireEvent.click(retry);
    expect(retry).toHaveFocus();
    expect(retry).toHaveAccessibleName("Retry loading playlists");
    expect(retry).toHaveAttribute("aria-busy", "true");
    expect(retry).toHaveAttribute("aria-disabled", "true");
    expect(
      screen.getByRole("link", { name: preview().title }),
    ).toBeInTheDocument();
    view.unmount();
    expect(fetcher.mock.calls[1][1]?.signal?.aborted).toBe(true);
  });
  it("recovers create result without duplicating drafts, then clears private dashboard on identity loss", async () => {
    vi.mocked(ownerApi.createCreatorPlaylist)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({
        playlist: playlistSnapshot(0),
        replayed: true,
        publishedVersion: null,
      });
    render(
      <PlaylistDashboard
        creatorId="owner"
        initial={{ playlists: [], nextCursor: null }}
      />,
    );
    expect(screen.getByRole("link", { name: "Videos" })).toHaveAttribute(
      "href",
      "/creator/videos",
    );
    fireEvent.click(screen.getByRole("button", { name: /New playlist/ }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Retry creating draft" }),
    );
    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith(
        `/creator/playlists/${playlistId}`,
      ),
    );
    expect(vi.mocked(ownerApi.createCreatorPlaylist).mock.calls[1][0]).toEqual(
      vi.mocked(ownerApi.createCreatorPlaylist).mock.calls[0][0],
    );
    act(() => window.dispatchEvent(new Event("wyp:identity-invalidated")));
    expect(
      screen.queryByRole("button", { name: /New playlist/ }),
    ).not.toBeInTheDocument();
  });
  it("shows saved playlist title and credit in History without consulting the current publication", () => {
    const saved = playlistSession();
    render(
      <SessionHistory
        viewerId="viewer"
        hasSessions
        scenarios={[]}
        runs={[
          {
            id: saved.id,
            target: saved.target,
            title: saved.title,
            status: saved.status,
            answeredCount: 0,
            totalCount: saved.items.length,
            createdAt: saved.createdAt,
            updatedAt: saved.updatedAt,
            accessedAt: saved.updatedAt,
            description: "Practice",
            replayAvailable: true,
            completedAt: null,
            endedAt: null,
            playlist: saved.playlist,
          },
        ]}
      />,
    );
    expect(screen.getByText(/Playlist by Coach Example/)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Resume playlist/ }),
    ).toHaveAttribute("href", `/play/${saved.id}`);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
