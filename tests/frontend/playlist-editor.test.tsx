import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, it, expect, vi } from "vitest";
import { PlaylistEditor } from "@/components/creator/PlaylistEditor";
import { PlaylistScenarioPicker } from "@/components/creator/PlaylistScenarioPicker";
import * as api from "@/lib/client/creator-playlist-api";
import { ApiClientError } from "@/lib/client/api-response";
import { candidate, playlistSnapshot, playlistId } from "./playlist-fixtures";
vi.mock("@/lib/client/creator-playlist-api", () => ({
  saveCreatorPlaylist: vi.fn(),
  getCreatorPlaylist: vi.fn(),
  listPlaylistScenarioCandidates: vi.fn(),
}));
vi.mock("@/components/auth/AuthStateSync", () => ({
  invalidateAccountView: () =>
    window.dispatchEvent(new Event("wyp:identity-invalidated")),
}));
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.saveCreatorPlaylist).mockImplementation(async (_id, input) => {
    const next = playlistSnapshot();
    next.revision = input.expectedRevision + 1;
    next.draft = {
      ...next.draft,
      revision: next.revision,
      content: input.content,
    };
    next.items = input.content.items.map((selection, position) => ({
      position,
      selection,
      preview: {
        ...candidate(Number(selection.scenarioId.slice(-2))),
        scenarioVersion: selection.scenarioVersion,
      },
      currentVersion: selection.scenarioVersion,
      issues: [],
    }));
    return { playlist: next, replayed: false, publishedVersion: null };
  });
});
function editor(reviewed = false) {
  const initial = playlistSnapshot(2, reviewed);
  initial.items[0].currentVersion = "creator-2";
  return render(
    <PlaylistEditor
      initial={initial}
      initialCandidates={{
        scenarios: [candidate(0), candidate(1), candidate(2)],
        nextCursor: null,
      }}
      profile={{ displayName: "Coach", revision: 1 }}
      viewerId="owner"
    />,
  );
}
describe("playlist editor interaction", () => {
  it("identifies the updated scenario before saving even when it is outside the loaded picker page", () => {
    const initial = playlistSnapshot();
    initial.items[0].currentVersion = "creator-2";
    render(
      <PlaylistEditor
        initial={initial}
        initialCandidates={{ scenarios: [candidate(1)], nextCursor: "more" }}
        profile={{ displayName: "Coach", revision: 1 }}
        viewerId="owner"
      />,
    );
    const order = within(screen.getByRole("list", { name: "Playlist order" }));
    fireEvent.click(order.getByRole("button", { name: "Update to latest" }));
    expect(order.getByRole("heading", { name: /Decision 1/ })).toHaveFocus();
    expect(order.getByText(/Selected version creator-2/)).toBeVisible();
    expect(order.getByText(/previous title/i)).toBeVisible();
  });

  it("compares versions, positions and descriptions, then allows an explicit retry against the viewed revision", async () => {
    const latest = playlistSnapshot();
    latest.revision = 5;
    latest.draft.revision = 3;
    latest.draft.content.description = "Remote notes";
    vi.mocked(api.getCreatorPlaylist).mockResolvedValueOnce(latest);
    vi.mocked(api.saveCreatorPlaylist).mockRejectedValueOnce(
      new ApiClientError("PLAYLIST_CONFLICT", "Changed", 409),
    );
    editor();
    fireEvent.change(screen.getByLabelText("Description (optional)"), {
      target: { value: "My notes" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Move Decision 2 up" }));
    fireEvent.click(screen.getByRole("button", { name: "Update to latest" }));
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect(await screen.findByRole("alert")).toHaveFocus();
    fireEvent.click(
      await screen.findByRole("button", { name: "Compare latest saved draft" }),
    );
    const mine = within(
      await screen.findByRole("region", { name: "My edits" }),
    );
    const theirs = within(
      screen.getByRole("region", { name: "Latest saved draft" }),
    );
    expect(mine.getByText("My notes")).toBeVisible();
    expect(theirs.getByText("Remote notes")).toBeVisible();
    expect(mine.getAllByRole("listitem")[1]).toHaveTextContent(
      /Decision 1.*creator-2/,
    );
    expect(theirs.getAllByRole("listitem")[0]).toHaveTextContent(
      /Decision 1.*creator-1/,
    );
    fireEvent.click(screen.getByRole("button", { name: "Keep my edits" }));
    expect(screen.getByLabelText("Playlist title")).toHaveFocus();
    expect(api.saveCreatorPlaylist).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Unsaved changes")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await screen.findByText("All changes saved.");
    expect(vi.mocked(api.saveCreatorPlaylist).mock.calls[1][1]).toMatchObject({
      expectedRevision: 5,
      content: {
        description: "My notes",
        items: [
          { scenarioId: candidate(1).scenarioId, scenarioVersion: "creator-1" },
          { scenarioId: candidate().scenarioId, scenarioVersion: "creator-2" },
        ],
      },
    });
  });

  it("preserves order edits made during a save and a lost response until a separate save", async () => {
    let reject!: (error: Error) => void;
    vi.mocked(api.saveCreatorPlaylist).mockImplementationOnce(
      () => new Promise((_, fail) => (reject = fail)),
    );
    editor();
    fireEvent.click(screen.getByRole("button", { name: "Move Decision 2 up" }));
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect(screen.getByText("Saving draft…")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Move Decision 1 up" }));
    await act(async () => reject(new Error("Offline")));
    fireEvent.click(screen.getByRole("button", { name: "Add Decision 3" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Retry the same save" }),
    );
    await screen.findByText("Unsaved changes");
    const order = within(screen.getByRole("list", { name: "Playlist order" }));
    expect(order.getAllByRole("heading").map((h) => h.textContent)).toEqual([
      "Decision 1",
      "Decision 2",
      "Decision 3",
    ]);
    expect(screen.getByRole("button", { name: /Review saved/ })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await screen.findByText("All changes saved.");
    const requests = vi
      .mocked(api.saveCreatorPlaylist)
      .mock.calls.map((call) => call[1]);
    expect(requests[0]).toEqual(requests[1]);
    expect(requests[2].requestId).not.toBe(requests[0].requestId);
    expect(requests[2].expectedRevision).toBe(2);
    expect(requests[2].content.items.map((item) => item.scenarioId)).toEqual([
      candidate().scenarioId,
      candidate(1).scenarioId,
      candidate(2).scenarioId,
    ]);
  });

  it("keeps published versions distinct and blocks review until unavailable selections are resolved", () => {
    const initial = playlistSnapshot();
    initial.items[0].currentVersion = "creator-2";
    const withdrawn = initial.items[1];
    withdrawn.currentVersion = null;
    withdrawn.issues = [
      {
        path: "items.1",
        code: "SCENARIO_UNAVAILABLE",
        message: "This scenario is withdrawn.",
      },
    ];
    initial.readiness = { canReview: false, issues: withdrawn.issues };
    render(
      <PlaylistEditor
        initial={initial}
        initialCandidates={{
          scenarios: [
            {
              ...candidate(),
              scenarioVersion: "creator-2",
              title: "Revised decision",
            },
          ],
          nextCursor: null,
        }}
        profile={{ displayName: "Coach", revision: 1 }}
        viewerId="owner"
      />,
    );
    const order = within(screen.getByRole("list", { name: "Playlist order" }));
    expect(screen.getByRole("button", { name: /Review saved/ })).toBeDisabled();
    const [pinned, unavailable] = order
      .getAllByRole("listitem")
      .map((row) => within(row));
    expect(unavailable.getByText(/This scenario is withdrawn/)).toBeVisible();
    expect(
      unavailable.getByRole("link", { name: /Open current/ }),
    ).toHaveAttribute("href", "/creator/scenarios/" + candidate(1).scenarioId);
    expect(
      unavailable.getByRole("button", { name: "Remove Decision 2" }),
    ).toBeEnabled();
    expect(pinned.getByRole("heading")).toHaveTextContent("Decision 1");
    fireEvent.click(pinned.getByText("Version identifiers"));
    expect(pinned.getByText(candidate().scenarioId)).toBeVisible();
    expect(pinned.getByText("creator-1")).toBeVisible();
    expect(pinned.getByText("creator-2")).toBeVisible();
    fireEvent.click(pinned.getByRole("button", { name: "Update to latest" }));
    expect(pinned.getByRole("heading")).toHaveTextContent("Revised decision");
    expect(
      pinned.queryByRole("button", { name: "Update to latest" }),
    ).toBeNull();
  });

  it("moves the dragged selection across multiple positions only when dropped", () => {
    editor();
    fireEvent.click(screen.getByRole("button", { name: "Add Decision 3" }));
    const order = within(screen.getByRole("list", { name: "Playlist order" }));
    const handle = order.getByTitle("Drag Decision 1 to reorder");
    const last = order.getByRole("heading", { name: "Decision 3" });
    fireEvent.pointerDown(handle, { button: 0, pointerId: 1 });
    fireEvent.pointerMove(last, { pointerId: 1 });
    expect(order.getAllByRole("heading")[2]).toBe(last);
    fireEvent.pointerCancel(last, { pointerId: 1 });
    expect(order.getAllByRole("heading")[2]).toBe(last);
    fireEvent.pointerDown(handle, { button: 0, pointerId: 2 });
    fireEvent.pointerMove(last, { pointerId: 2 });
    fireEvent.pointerUp(last, { pointerId: 2 });
    expect(order.getAllByRole("heading").map((h) => h.textContent)).toEqual([
      "Decision 2",
      "Decision 3",
      "Decision 1",
    ]);
    expect(order.getByRole("heading", { name: "Decision 1" })).toHaveFocus();
    expect(screen.getByText("Decision 1 moved to position 3.")).toHaveAttribute(
      "role",
      "status",
    );
  });

  it("dismisses Undo without restoring the removed scenario", () => {
    editor();
    fireEvent.click(screen.getByRole("button", { name: "Remove Decision 1" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Dismiss notification" }),
    );
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Remove Decision 1" }),
    ).toBeNull();
    expect(screen.getByRole("button", { name: "Save draft" })).toBeEnabled();
  });
  it("announces Undo and restores the original position and pin without losing later work", () => {
    editor();
    const order = within(screen.getByRole("list", { name: "Playlist order" }));
    fireEvent.click(order.getByRole("button", { name: "Remove Decision 1" }));
    expect(screen.getByText(/Decision 1 removed.*Undo/)).toHaveAttribute(
      "role",
      "status",
    );
    fireEvent.click(screen.getByRole("button", { name: "Add Decision 3" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(order.getAllByRole("heading").map((h) => h.textContent)).toEqual([
      "Decision 1",
      "Decision 2",
      "Decision 3",
    ]);
    expect(order.getByRole("heading", { name: "Decision 1" })).toHaveFocus();
    expect(
      order.getByRole("button", { name: "Update to latest" }),
    ).toBeEnabled();
    expect(
      order.getByRole("button", { name: "Move Decision 1 up" }),
    ).toBeDisabled();
    expect(
      order.getByRole("button", { name: "Move Decision 3 down" }),
    ).toBeDisabled();
    fireEvent.click(order.getByRole("button", { name: "Remove Decision 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Add Decision 1" }));
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });
  it("explains a selection which became unavailable between search and save", async () => {
    const message =
      "Selection 3 is no longer available. Remove it and search again for a published version.";
    vi.mocked(api.saveCreatorPlaylist).mockRejectedValueOnce(
      new ApiClientError("INVALID_REQUEST", "The request is invalid.", 400, {
        issues: [{ path: "items.2", code: "INVALID_SELECTION", message }],
      }),
    );
    editor();
    fireEvent.click(screen.getByRole("button", { name: "Add Decision 3" }));
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(
      screen.getByRole("button", { name: "Remove Decision 3" }),
    ).toBeEnabled();
  });

  it("keeps selections across searches and returns focus when closing the phone picker", async () => {
    editor();
    const open = screen.getByRole("button", { name: "Add scenarios" });
    fireEvent.click(open);
    const picker = within(
      screen.getByRole("dialog", { name: "Add scenarios" }),
    );
    fireEvent.click(picker.getByRole("button", { name: "Add Decision 3" }));
    vi.mocked(api.listPlaylistScenarioCandidates).mockResolvedValueOnce({
      scenarios: [candidate(2), candidate(3)],
      nextCursor: null,
    });
    const input = picker.getByRole("searchbox", { name: /title or player/i });
    fireEvent.change(input, { target: { value: "Decision" } });
    fireEvent.click(picker.getByRole("button", { name: "Search" }));
    const add = await picker.findByRole("button", { name: "Add Decision 4" });
    expect(
      picker.getByRole("button", { name: "Added Decision 3" }),
    ).toBeDisabled();
    fireEvent.click(add);
    fireEvent.click(picker.getByRole("button", { name: "Done" }));
    expect(open).toHaveFocus();
    const order = screen.getByRole("list", { name: "Playlist order" });
    expect(
      within(order)
        .getAllByRole("heading")
        .map((h) => h.textContent),
    ).toEqual(["Decision 1", "Decision 2", "Decision 3", "Decision 4"]);
  });

  it("shows the last saved revision and local time while protecting unsaved work", async () => {
    editor();
    const toolbar = within(
      screen.getByRole("region", { name: "Draft actions" }),
    );
    expect(toolbar.getByText(/Revision 1/)).toBeVisible();
    expect(toolbar.getByRole("time")).toHaveAttribute(
      "datetime",
      playlistSnapshot().draft.savedAt,
    );
    const title = screen.getByLabelText("Playlist title");
    fireEvent.change(title, { target: { value: "" } });
    const leave = vi.spyOn(window, "confirm").mockReturnValue(false);
    try {
      expect(
        fireEvent.click(screen.getByRole("link", { name: /Creator Studio/ })),
      ).toBe(false);
      expect(leave).toHaveBeenCalledOnce();
      expect(title).toHaveValue("");
      expect(toolbar.getByRole("button", { name: /Review/ })).toBeDisabled();
      expect(
        window.dispatchEvent(new Event("beforeunload", { cancelable: true })),
      ).toBe(false);
      fireEvent.click(toolbar.getByRole("button", { name: "Save draft" }));
      expect(await toolbar.findByText(/Revision 2/)).toBeVisible();
      expect(
        window.dispatchEvent(new Event("beforeunload", { cancelable: true })),
      ).toBe(true);
    } finally {
      leave.mockRestore();
    }
  });

  it("updates account-wide credit without losing a draft edit or showing a stale review", async () => {
    editor(true);
    expect(screen.getByText(/· Reviewed/)).toBeVisible();
    fireEvent.change(screen.getByLabelText("Playlist title"), {
      target: { value: "In progress" },
    });
    const response = Response.json({
      profile: { displayName: "New Coach", revision: 2 },
      replayed: false,
    });
    const save = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(response);
    try {
      fireEvent.click(screen.getByRole("button", { name: "Edit public name" }));
      fireEvent.change(screen.getByLabelText("Public display name"), {
        target: { value: " New   Coach " },
      });
      fireEvent.click(screen.getByRole("button", { name: "Save public name" }));
      expect(await screen.findByText("New Coach")).toBeVisible();
      expect(screen.getByText(/Ready for review/)).toBeVisible();
      expect(screen.getByLabelText("Playlist title")).toHaveValue(
        "In progress",
      );
      expect(screen.queryByRole("link", { name: /Review saved/ })).toBeNull();
    } finally {
      save.mockRestore();
    }
  });
  it("adds, reorders with keyboard focus, removes and saves explicit version updates", async () => {
    editor();
    expect(
      screen.getByRole("button", { name: "Added Decision 1" }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Add Decision 3" }));
    expect(
      screen.queryByRole("link", { name: /Review saved/ }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Move Decision 3 up" }));
    expect(
      screen.getAllByRole("heading", { name: "Decision 3" })[0],
    ).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Remove Decision 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Update to latest" }));
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() =>
      expect(screen.getByText("All changes saved.")).toBeInTheDocument(),
    );
    expect(api.saveCreatorPlaylist).toHaveBeenCalledWith(
      playlistId,
      expect.objectContaining({
        expectedRevision: 1,
        content: expect.objectContaining({
          items: [
            {
              scenarioId: candidate().scenarioId,
              scenarioVersion: "creator-2",
            },
            {
              scenarioId: candidate(2).scenarioId,
              scenarioVersion: "creator-1",
            },
          ],
        }),
      }),
      expect.any(AbortSignal),
    );
    expect(
      screen.getByRole("link", { name: /Review saved/ }),
    ).toBeInTheDocument();
  });
  it("retries an uncertain save identically while preserving later typing", async () => {
    vi.mocked(api.saveCreatorPlaylist).mockRejectedValueOnce(
      new Error("Offline"),
    );
    editor();
    fireEvent.change(screen.getByLabelText("Playlist title"), {
      target: { value: "First title" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await screen.findByText(/We couldn’t confirm this save/);
    fireEvent.change(screen.getByLabelText("Playlist title"), {
      target: { value: "Later title" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Retry the same save" }),
    );
    await waitFor(() =>
      expect(api.saveCreatorPlaylist).toHaveBeenCalledTimes(2),
    );
    expect(vi.mocked(api.saveCreatorPlaylist).mock.calls[1][1]).toEqual(
      vi.mocked(api.saveCreatorPlaylist).mock.calls[0][1],
    );
    expect(screen.getByLabelText("Playlist title")).toHaveValue("Later title");
    expect(
      screen.queryByRole("link", { name: /Review saved/ }),
    ).not.toBeInTheDocument();
  });
  it("retains local edits on conflict until explicit replacement and clears on identity loss", async () => {
    const latest = playlistSnapshot();
    latest.revision = 3;
    latest.draft.content.title = "Saved elsewhere";
    vi.mocked(api.getCreatorPlaylist).mockResolvedValue(latest);
    vi.mocked(api.saveCreatorPlaylist).mockRejectedValueOnce(
      new ApiClientError("PLAYLIST_CONFLICT", "Changed", 409),
    );
    editor();
    fireEvent.change(screen.getByLabelText("Playlist title"), {
      target: { value: "Local text" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Compare latest saved draft" }),
    );
    await screen.findByRole("heading", { name: "Latest saved draft" });
    expect(screen.getByLabelText("Playlist title")).toHaveValue("Local text");
    fireEvent.click(
      screen.getByRole("button", {
        name: "Replace my edits with this saved draft",
      }),
    );
    expect(screen.getByLabelText("Playlist title")).toHaveValue(
      "Saved elsewhere",
    );
    act(() => window.dispatchEvent(new Event("wyp:identity-invalidated")));
    expect(screen.queryByLabelText("Playlist title")).not.toBeInTheDocument();
  });
  it("rejects a late picker search result and disables additions at twenty items", async () => {
    let resolve!: (
      value: Awaited<ReturnType<typeof api.listPlaylistScenarioCandidates>>,
    ) => void;
    vi.mocked(api.listPlaylistScenarioCandidates)
      .mockImplementationOnce(() => new Promise((r) => (resolve = r)))
      .mockResolvedValueOnce({ scenarios: [candidate(3)], nextCursor: null });
    render(
      <PlaylistScenarioPicker
        initial={{ scenarios: [], nextCursor: null }}
        selected={Array.from({ length: 20 }, (_, i) => candidate(i))}
        onAdd={vi.fn()}
      />,
    );
    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "first" } });
    fireEvent.submit(input.closest("form")!);
    fireEvent.change(input, { target: { value: "second" } });
    fireEvent.submit(input.closest("form")!);
    await screen.findByText("Decision 4");
    await act(async () =>
      resolve({ scenarios: [candidate(25)], nextCursor: null }),
    );
    expect(screen.queryByText("Decision 26")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Added Decision 4" }),
    ).toBeDisabled();
  });
});
