import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CreatorDashboard } from "@/components/creator/CreatorDashboard";
import { CreatorStatus } from "@/components/creator/CreatorStatus";
import * as api from "@/lib/client/creator-api";
import { ApiClientError } from "@/lib/client/api-response";
import { creatorSummary, commandId, when } from "./creator-fixtures";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/client/creator-api", () => ({
  listCreatorScenarios: vi.fn(),
}));
vi.mock("@/components/auth/AuthStateSync", () => ({
  invalidateAccountView: () =>
    window.dispatchEvent(new Event("wyp:identity-invalidated")),
}));
beforeEach(() => {
  vi.mocked(api.listCreatorScenarios)
    .mockReset()
    .mockResolvedValue({ scenarios: [], nextCursor: null });
});
describe("creator dashboard", () => {
  it("starts with only the YouTube field and can return to the dashboard", () => {
    render(<CreatorDashboard initial={{ scenarios: [], nextCursor: null }} />);
    fireEvent.click(screen.getByRole("button", { name: "New scenario →" }));
    expect(screen.getByText(/01.*Source and round/)).toBeVisible();
    expect(screen.getAllByRole("textbox")).toEqual([
      screen.getByLabelText("YouTube URL"),
    ]);
    expect(
      screen.getByRole("button", { name: "Use this video" }),
    ).toBeVisible();
    fireEvent.click(
      screen.getByRole("button", { name: /Back to Creator Studio/ }),
    );
    expect(
      screen.getByText("Your first scenario starts with one moment."),
    ).toBeInTheDocument();
  });
  it("binds each fixed filter to a fresh cursor and ignores a delayed older response", async () => {
    let oldResolve!: (
      v: Awaited<ReturnType<typeof api.listCreatorScenarios>>,
    ) => void;
    vi.mocked(api.listCreatorScenarios)
      .mockImplementationOnce(() => new Promise((r) => (oldResolve = r)))
      .mockResolvedValueOnce({ scenarios: [], nextCursor: null });
    render(
      <CreatorDashboard
        initial={{ scenarios: [creatorSummary()], nextCursor: "old-cursor" }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Published" }));
    fireEvent.click(screen.getByRole("button", { name: "Withdrawn" }));
    await waitFor(() =>
      expect(
        screen.getByText("No scenarios in this view yet."),
      ).toBeInTheDocument(),
    );
    await act(async () =>
      oldResolve({ scenarios: [creatorSummary()], nextCursor: "stale" }),
    );
    expect(screen.queryByText(creatorSummary().title)).not.toBeInTheDocument();
    expect(
      vi
        .mocked(api.listCreatorScenarios)
        .mock.calls.map((call) => call.slice(0, 2)),
    ).toEqual([
      [null, "published"],
      [null, "withdrawn"],
    ]);
    expect(vi.mocked(api.listCreatorScenarios).mock.calls[0][2]?.aborted).toBe(
      true,
    );
    fireEvent.click(screen.getByRole("button", { name: "Private drafts" }));
    await waitFor(() =>
      expect(api.listCreatorScenarios).toHaveBeenLastCalledWith(
        null,
        "unpublished",
        expect.any(AbortSignal),
        "",
      ),
    );
  });
  it("keeps loaded rows on a failed title search and retries the first page in the same view", async () => {
    const old = creatorSummary();
    const found = { ...old, id: commandId, title: "Retake from B" };
    vi.mocked(api.listCreatorScenarios)
      .mockResolvedValueOnce({ scenarios: [old], nextCursor: "more" })
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ scenarios: [found], nextCursor: null });
    render(
      <CreatorDashboard initial={{ scenarios: [old], nextCursor: null }} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Private drafts" }));
    await screen.findByRole("button", { name: "Load more scenarios" });
    fireEvent.change(screen.getByRole("searchbox", { name: "Search titles" }), {
      target: { value: "Retake" },
    });
    await screen.findByRole("alert");
    expect(screen.getByRole("link", { name: old.title })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Retry loading" }));
    expect(
      await screen.findByRole("link", { name: found.title }),
    ).toBeVisible();
    expect(screen.queryByRole("link", { name: old.title })).toBeNull();
    expect(screen.getByRole("searchbox")).toHaveValue("Retake");
    expect(
      screen.getByRole("button", { name: "Private drafts", pressed: true }),
    ).toBeVisible();
  });
  it("returns to the same title on page two with its search and publication filter", async () => {
    const initial = { scenarios: [creatorSummary()], nextCursor: null };
    const first = {
      scenarios: [{ ...creatorSummary(), title: "Opening A" }],
      nextCursor: "next",
    };
    const second = {
      scenarios: [{ ...creatorSummary(), title: "Opening B", id: commandId }],
      nextCursor: null,
    };
    vi.mocked(api.listCreatorScenarios).mockImplementation(async (cursor) =>
      cursor ? second : first,
    );
    const dashboard = <CreatorDashboard creatorId="author" initial={initial} />;
    const { unmount } = render(dashboard);
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "Opening" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Private drafts" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Load more scenarios" }),
    );
    const selected = await screen.findByRole("link", { name: "Opening B" });
    document.addEventListener("click", (event) => event.preventDefault(), {
      once: true,
    });
    fireEvent.click(selected);
    unmount();
    render(dashboard);
    const returned = await screen.findByRole("link", { name: "Opening B" });
    expect(screen.getByRole("searchbox")).toHaveValue("Opening");
    expect(
      screen.getByRole("button", { name: "Private drafts", pressed: true }),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: "Opening A" })).toBeVisible();
    await waitFor(() => expect(returned).toHaveFocus());
  });
  it("clears a search that matched nothing and offers creation for the empty catalogue", async () => {
    render(<CreatorDashboard initial={{ scenarios: [], nextCursor: null }} />);
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "Not found" },
    });
    fireEvent.click(
      await screen.findByRole("button", { name: "Clear filters" }),
    );
    expect(screen.getByRole("searchbox")).toHaveValue("");
    fireEvent.click(
      await screen.findByRole("button", { name: "Create your first scenario" }),
    );
    expect(screen.getByLabelText("YouTube URL")).toBeVisible();
  });
  it("appends unique rows on pagination", async () => {
    const next = {
      ...creatorSummary(),
      id: commandId,
      title: "Another moment",
    };
    vi.mocked(api.listCreatorScenarios).mockResolvedValue({
      scenarios: [creatorSummary(), next],
      nextCursor: null,
    });
    render(
      <CreatorDashboard
        initial={{ scenarios: [creatorSummary()], nextCursor: "next" }}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Load more scenarios" }),
    );
    await screen.findByRole("link", { name: "Another moment" });
    expect(
      screen.getAllByRole("link", { name: creatorSummary().title }),
    ).toHaveLength(1);
    expect(api.listCreatorScenarios).toHaveBeenCalledWith(
      "next",
      "all",
      expect.any(AbortSignal),
      "",
    );
  });
  it("removes owner rows when role access expires", async () => {
    vi.mocked(api.listCreatorScenarios).mockRejectedValue(
      new ApiClientError("CREATOR_REQUIRED", "Expired", 403),
    );
    render(
      <CreatorDashboard
        initial={{ scenarios: [creatorSummary()], nextCursor: "next" }}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Load more scenarios" }),
    );
    await screen.findByText(/Refreshing creator access/);
    expect(screen.queryByText(creatorSummary().title)).not.toBeInTheDocument();
  });
  it("separates a restricted publication from an incomplete replacement and shows when it was saved", () => {
    const replacement = {
      ...creatorSummary(),
      canReview: false,
      draftRevision: 3,
      updatedAt: "2026-12-01T11:00:00.000Z",
      publication: {
        state: "published" as const,
        currentVersion: "creator-1",
        publishedAt: when,
        operatorVisibility: {
          hidden: true,
          reason: "Wrong source",
          changedAt: when,
        },
        hasUnpublishedChanges: true,
      },
    };
    render(
      <CreatorDashboard
        initial={{ scenarios: [replacement], nextCursor: null }}
      />,
    );
    const table = screen.getByRole("table", { name: "Your scenarios" });
    for (const status of [
      "Published",
      "Incomplete",
      "Unpublished changes",
      "Hidden by operator",
      "Needs attention",
      "Draft 3",
    ])
      expect(table).toHaveTextContent(status);
    expect(screen.getByRole("time")).toHaveAttribute("datetime", when);
    expect(screen.getByRole("link", { name: "Edit draft" })).toHaveAttribute(
      "href",
      "/creator/scenarios/" + replacement.id,
    );
    expect(screen.getByRole("link", { name: /Review/ })).toHaveAttribute(
      "href",
      "/creator/scenarios/" + replacement.id + "/review",
    );
  });
  it("shows live publication separately from unsaved publication updates", () => {
    render(
      <CreatorStatus
        publication={{
          state: "published",
          currentVersion: "creator-1",
          publishedAt: when,
          hasUnpublishedChanges: true,
          operatorVisibility: { hidden: false, reason: null, changedAt: null },
        }}
        reviewed={false}
        canReview={true}
      />,
    );
    expect(screen.getByText(/^Published ·/)).toBeInTheDocument();
    expect(screen.getByText(/Unpublished changes/)).toBeInTheDocument();
  });
});

it("keeps Videos on the connected dashboard and out of new scenario creation", () => {
  render(
    <CreatorDashboard
      creatorId="owner"
      initial={{ scenarios: [], nextCursor: null }}
    />,
  );
  expect(screen.getByRole("link", { name: "Videos" })).toHaveAttribute(
    "href",
    "/creator/videos",
  );
  fireEvent.click(screen.getByRole("button", { name: /New scenario/ }));
  expect(screen.getByLabelText("YouTube URL")).toBeVisible();
  expect(
    screen.queryByRole("link", { name: /videos|upload/i }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("combobox", { name: /video source|recording/i }),
  ).not.toBeInTheDocument();
});

it("keeps connected sections out of the sample dashboard", () => {
  render(<CreatorDashboard initial={{ scenarios: [], nextCursor: null }} />);
  expect(
    screen.queryByRole("link", { name: /Videos|Playlists/ }),
  ).not.toBeInTheDocument();
});
