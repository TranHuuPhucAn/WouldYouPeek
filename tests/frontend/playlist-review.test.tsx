import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, it, expect, vi } from "vitest";
import { PlaylistReview } from "@/components/creator/PlaylistReview";
import * as api from "@/lib/client/creator-playlist-api";
import { ApiClientError } from "@/lib/client/api-response";
import {
  playlistSnapshot,
  reviewPreview,
  checklist,
  playlistId,
  reviewId,
  publicationId,
  when,
} from "./playlist-fixtures";
vi.mock("@/lib/client/creator-playlist-api", () => ({
  getCreatorPlaylistReview: vi.fn(),
  getCreatorPlaylist: vi.fn(),
  publishCreatorPlaylist: vi.fn(),
  reviewCreatorPlaylist: vi.fn(),
  unpublishCreatorPlaylist: vi.fn(),
}));
vi.mock("@/components/auth/AuthStateSync", () => ({
  invalidateAccountView: () =>
    window.dispatchEvent(new Event("wyp:identity-invalidated")),
}));
function published() {
  const value = playlistSnapshot(2, true);
  value.revision = 3;
  value.publication = {
    state: "published",
    currentVersion: publicationId,
    publishedAt: when,
    hasUnpublishedChanges: false,
    availability: "available",
    issues: [],
  };
  return value;
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.reviewCreatorPlaylist).mockResolvedValue({
    playlist: playlistSnapshot(2, true),
    replayed: false,
    publishedVersion: null,
  });
  vi.mocked(api.publishCreatorPlaylist).mockResolvedValue({
    playlist: published(),
    replayed: false,
    publishedVersion: publicationId,
  });
  const withdrawn = published();
  withdrawn.revision = 4;
  withdrawn.publication.state = "withdrawn";
  withdrawn.review = null;
  vi.mocked(api.unpublishCreatorPlaylist).mockResolvedValue({
    playlist: withdrawn,
    replayed: false,
    publishedVersion: null,
  });
  vi.mocked(api.getCreatorPlaylist).mockResolvedValue(playlistSnapshot());
  vi.mocked(api.getCreatorPlaylistReview).mockResolvedValue(reviewPreview());
});
function setup() {
  render(
    <PlaylistReview
      initial={playlistSnapshot()}
      initialPreview={reviewPreview()}
      viewerId="owner"
    />,
  );
}
function checks() {
  screen.getAllByRole("checkbox").forEach((input) => fireEvent.click(input));
}
describe("playlist review and publication", () => {
  it("shows the public card beside the saved details and links to the exact versioned sequence", () => {
    const playlist = playlistSnapshot(3);
    playlist.items[0].preview!.provenance = "ai-assisted";
    playlist.items[0].currentVersion = "creator-2";
    render(
      <PlaylistReview
        initial={playlist}
        initialPreview={reviewPreview(playlist)}
        viewerId="owner"
      />,
    );
    const card = within(screen.getByRole("article"));
    expect(card.getByText("Creator playlist")).toBeVisible();
    expect(card.getByText("3 decisions")).toBeVisible();
    expect(card.getByText("By Coach Example")).toBeVisible();
    expect(card.getByRole("link", { name: "Open playlist →" })).toHaveAttribute(
      "href",
      "#playlist-sequence",
    );
    expect(card.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getAllByText("Two different perspectives.")).toHaveLength(2);
    const order = screen.getByRole("list", { name: "Playlist order" });
    expect(order).toHaveAttribute("id", "playlist-sequence");
    expect(
      within(order)
        .getAllByRole("heading")
        .map((x) => x.textContent),
    ).toEqual(["Decision 1", "Decision 2", "Decision 3"]);
    expect(
      within(order).getByText(/Creator-reviewed · AI-assisted analysis/),
    ).toBeVisible();
    expect(within(order).getByText(/Newer version creator-2/)).toHaveAttribute(
      "href",
      "/creator/playlists/" + playlistId + "#playlist-item-0",
    );
  });
  it("links each blocker to the editor and keeps an earlier publication manageable", () => {
    const playlist = published();
    playlist.review = null;
    playlist.readiness = {
      canReview: false,
      issues: [
        { path: "title", code: "REQUIRED", message: "Add a title." },
        {
          path: "items.1",
          code: "SCENARIO_UNAVAILABLE",
          message: "Scenario unavailable.",
        },
        { path: "displayName", code: "REQUIRED", message: "Add credit." },
      ],
    };
    render(
      <PlaylistReview
        initial={playlist}
        initialPreview={null}
        viewerId="owner"
      />,
    );
    for (const [name, target] of [
      ["Add a title.", "playlist-title"],
      ["Scenario unavailable.", "playlist-item-1"],
      ["Add credit.", "playlist-credit"],
    ]) {
      expect(
        screen.getByRole("link", { name: new RegExp(name) }),
      ).toHaveAttribute(
        "href",
        "/creator/playlists/" + playlistId + "#" + target,
      );
    }
    expect(
      screen.getByRole("button", { name: "Mark reviewed" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Unpublish playlist" }),
    ).toBeEnabled();
  });
  it("reviews exact draft and public-name revision before publishing and withdrawing", async () => {
    setup();
    expect(
      screen.getByRole("button", { name: "Mark reviewed" }),
    ).toBeDisabled();
    expect(screen.queryByRole("iframe")).not.toBeInTheDocument();
    expect(screen.getByText("0 of 4 checked")).toBeVisible();
    checks();
    expect(screen.getByText("4 of 4 checked")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Mark reviewed" }));
    await screen.findByRole("button", { name: "This revision is reviewed" });
    expect(api.reviewCreatorPlaylist).toHaveBeenCalledWith(
      playlistId,
      {
        requestId: expect.any(String),
        expectedRevision: 1,
        profileRevision: 1,
        checklist: checklist(),
      },
      expect.any(AbortSignal),
    );
    fireEvent.click(screen.getByRole("button", { name: "Publish playlist" }));
    await screen.findByText(/Playlist published/);
    expect(api.publishCreatorPlaylist).toHaveBeenCalledWith(
      playlistId,
      { requestId: expect.any(String), expectedRevision: 2, reviewId },
      expect.any(AbortSignal),
    );
    expect(
      screen.queryByText(publicationId, { exact: false }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Unpublish playlist" }));
    const dialog = screen.getByRole("dialog", { name: "Unpublish playlist?" });
    expect(
      within(dialog).getByRole("button", { name: "Cancel" }),
    ).toHaveFocus();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(
      screen.getByRole("link", { name: /View Library entry/ }),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Publish playlist" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Unpublish playlist" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm unpublish" }));
    await screen.findByText(/Playlist withdrawn/);
    expect(screen.getByRole("button", { name: "Republish" })).toBeDisabled();
    expect(
      screen.queryByRole("link", { name: /View Library entry/ }),
    ).not.toBeInTheDocument();
  });
  it("recovers an unknown publish outcome with exactly the same command", async () => {
    vi.mocked(api.publishCreatorPlaylist).mockRejectedValueOnce(
      new Error("Offline"),
    );
    render(
      <PlaylistReview
        initial={playlistSnapshot(2, true)}
        initialPreview={reviewPreview(playlistSnapshot(2, true))}
        viewerId="owner"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Publish playlist" }));
    const retry = await screen.findByRole("button", {
      name: "Retry the same action",
    });
    expect(
      screen.getByRole("button", { name: "Publish playlist" }),
    ).toBeDisabled();
    fireEvent.click(retry);
    await screen.findByText(/Playlist published/);
    expect(vi.mocked(api.publishCreatorPlaylist).mock.calls[1][1]).toEqual(
      vi.mocked(api.publishCreatorPlaylist).mock.calls[0][1],
    );
  });
  it("avoids promising public access when a retried update is already blocked", async () => {
    const draft = published();
    draft.publication.hasUnpublishedChanges = true;
    const latest = published();
    latest.revision = draft.revision + 1;
    latest.publication.availability = "blocked";
    latest.review = null;
    vi.mocked(api.publishCreatorPlaylist).mockResolvedValueOnce({
      playlist: latest,
      replayed: true,
      publishedVersion: publicationId,
    });
    render(
      <PlaylistReview
        initial={draft}
        initialPreview={reviewPreview(draft)}
        viewerId="owner"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Publish update" }));
    await screen.findByText("New starts are blocked");
    expect(screen.queryByText(/can now open/)).toBeNull();
    expect(
      screen.queryByRole("link", { name: "View Library entry" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Reload latest review" }),
    ).toBeEnabled();
  });
  it("requires reloading the blockers if a selection becomes unavailable after review", async () => {
    const draft = playlistSnapshot(2, true);
    vi.mocked(api.publishCreatorPlaylist).mockRejectedValueOnce(
      new ApiClientError("DRAFT_NOT_READY", "Review blocked", 422),
    );
    render(
      <PlaylistReview
        initial={draft}
        initialPreview={reviewPreview(draft)}
        viewerId="owner"
      />,
    );
    const publish = screen.getByRole("button", { name: "Publish playlist" });
    fireEvent.click(publish);
    await screen.findByRole("alert");
    expect(publish).toBeDisabled();
  });
  it("requires reload on profile/revision conflict and does not replace visible metadata silently", async () => {
    vi.mocked(api.reviewCreatorPlaylist).mockRejectedValueOnce(
      new ApiClientError("PLAYLIST_CONFLICT", "Changed", 409),
    );
    const next = reviewPreview();
    next.profileRevision = 2;
    next.credit = { kind: "creator", displayName: "New name" };
    vi.mocked(api.getCreatorPlaylistReview).mockResolvedValue(next);
    setup();
    checks();
    fireEvent.click(screen.getByRole("button", { name: "Mark reviewed" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Reload latest review" }),
    );
    await screen.findByText("New name");
    expect(
      screen.getByRole("button", { name: "Mark reviewed" }),
    ).toBeDisabled();
    checks();
    fireEvent.click(screen.getByRole("button", { name: "Mark reviewed" }));
    await waitFor(() =>
      expect(api.reviewCreatorPlaylist).toHaveBeenCalledTimes(2),
    );
    expect(
      vi.mocked(api.reviewCreatorPlaylist).mock.calls[1][1].profileRevision,
    ).toBe(2);
    act(() => window.dispatchEvent(new Event("wyp:identity-invalidated")));
    expect(screen.queryByText("New name")).not.toBeInTheDocument();
  });
});
