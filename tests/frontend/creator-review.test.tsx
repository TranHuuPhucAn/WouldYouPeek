import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CreatorReview } from "@/components/creator/CreatorReview";
import * as api from "@/lib/client/creator-api";
import { ApiClientError } from "@/lib/client/api-response";
import {
  creatorSnapshot,
  creatorPreview,
  creatorId,
  reviewId,
  allChecked,
  when,
} from "./creator-fixtures";
vi.mock("@/lib/client/creator-api", () => ({
  getCreatorReview: vi.fn(),
  getCreatorScenario: vi.fn(),
  reviewCreatorScenario: vi.fn(),
  publishCreatorScenario: vi.fn(),
  unpublishCreatorScenario: vi.fn(),
}));
vi.mock("@/components/auth/AuthStateSync", () => ({
  invalidateAccountView: () =>
    window.dispatchEvent(new Event("wyp:identity-invalidated")),
}));
vi.mock("@/components/creator/ScenarioPreview", () => ({
  ScenarioPreview: ({
    preview,
  }: {
    preview: import("@/contracts/creator").CreatorReviewPreview;
  }) => (
    <input
      aria-label="Preview state marker"
      defaultValue="preserved"
      data-owner-revision={preview.scenario.revision}
    />
  ),
}));
beforeEach(() => {
  vi.mocked(api.reviewCreatorScenario)
    .mockReset()
    .mockResolvedValue({
      scenario: creatorSnapshot(true, true),
      replayed: false,
      publishedVersion: null,
    });
  vi.mocked(api.publishCreatorScenario).mockReset().mockResolvedValue({
    scenario: published(),
    replayed: false,
    publishedVersion: "creator-1",
  });
  vi.mocked(api.unpublishCreatorScenario).mockReset().mockResolvedValue({
    scenario: withdrawn(),
    replayed: false,
    publishedVersion: null,
  });
  vi.mocked(api.getCreatorScenario)
    .mockReset()
    .mockResolvedValue(creatorSnapshot());
  vi.mocked(api.getCreatorReview)
    .mockReset()
    .mockResolvedValue(creatorPreview());
});
function published() {
  const s = creatorSnapshot(true, true);
  s.revision = 3;
  s.publication = {
    state: "published",
    currentVersion: "creator-1",
    publishedAt: when,
    hasUnpublishedChanges: false,
    operatorVisibility: { hidden: false, reason: null, changedAt: null },
  };
  return s;
}
function withdrawn() {
  const s = published();
  s.revision = 4;
  s.review = null;
  s.publication.state = "withdrawn";
  return s;
}
function renderReview(s = creatorSnapshot()) {
  return render(
    <CreatorReview
      initial={s}
      initialPreview={s.readiness.canReview ? creatorPreview(s) : null}
      viewerId="owner"
    />,
  );
}
function checkAll() {
  for (const input of screen.getAllByRole("checkbox")) fireEvent.click(input);
}
describe("review and publication controls", () => {
  it("requires all seven checks, persists the exact saved revision, and publishes with its review receipt", async () => {
    renderReview();
    expect(api.reviewCreatorScenario).not.toHaveBeenCalled();
    const mark = screen.getByRole("button", { name: "Mark reviewed" });
    expect(mark).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Publish scenario" }),
    ).toBeDisabled();
    expect(screen.getByText("0 of 7 checked")).toBeVisible();
    const boxes = screen.getAllByRole("checkbox");
    for (const input of boxes.slice(0, 6)) fireEvent.click(input);
    expect(screen.getByText("6 of 7 checked")).toBeVisible();
    expect(mark).toBeDisabled();
    fireEvent.click(boxes[6]);
    expect(screen.getByText("7 of 7 checked")).toBeVisible();
    expect(mark).toBeEnabled();
    fireEvent.change(screen.getByLabelText("Preview state marker"), {
      target: { value: "Still at continuation" },
    });
    fireEvent.click(mark);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "This revision is reviewed" }),
      ).toBeInTheDocument(),
    );
    expect(api.reviewCreatorScenario).toHaveBeenCalledWith(
      creatorId,
      {
        requestId: expect.any(String),
        expectedRevision: 1,
        checklist: allChecked(),
      },
      expect.any(AbortSignal),
    );
    expect(screen.getByLabelText("Preview state marker")).toHaveValue(
      "Still at continuation",
    );
    expect(screen.getByLabelText("Preview state marker")).toHaveAttribute(
      "data-owner-revision",
      "2",
    );
    fireEvent.click(screen.getByRole("button", { name: "Publish scenario" }));
    await waitFor(() =>
      expect(api.publishCreatorScenario).toHaveBeenCalledTimes(1),
    );
    expect(api.publishCreatorScenario).toHaveBeenCalledWith(
      creatorId,
      { requestId: expect.any(String), expectedRevision: 2, reviewId },
      expect.any(AbortSignal),
    );
    expect(
      await screen.findByRole("link", { name: "View Library entry" }),
    ).toHaveAttribute("href", `/library/${creatorId}`);
    expect(
      screen.queryByRole("button", { name: "Publish update" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Back to Studio" }),
    ).toHaveAttribute("href", "/creator");
    expect(screen.getByText(/is now visible in the Library/)).toHaveTextContent(
      published().draft.content.title,
    );
  });
  it("does not allow review or publication of incomplete drafts", () => {
    renderReview(creatorSnapshot(false));
    expect(
      screen.getByText("Scenario review · Saved revision 1"),
    ).toBeVisible();
    expect(screen.getByText("Private draft · Incomplete draft")).toBeVisible();
    expect(
      screen.getByRole("link", { name: /^Decision question ·/ }),
    ).toHaveAttribute(
      "href",
      `/creator/scenarios/${creatorId}#creator-question`,
    );
    expect(
      screen.getByRole("heading", { name: "Complete the draft before review" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByLabelText("Preview state marker"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Mark reviewed" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Publish scenario" }),
    ).toBeDisabled();
  });
  it("recovers a lost publication response using the same UUID and review receipt", async () => {
    vi.mocked(api.publishCreatorScenario).mockRejectedValueOnce(
      new Error("Lost reply"),
    );
    renderReview(creatorSnapshot(true, true));
    fireEvent.click(screen.getByRole("button", { name: "Publish scenario" }));
    await screen.findByRole("button", { name: "Retry the same action" });
    const command = vi.mocked(api.publishCreatorScenario).mock.calls[0][1];
    expect(
      screen.getByRole("button", { name: "Publish scenario" }),
    ).toBeDisabled();
    fireEvent.click(
      screen.getByRole("button", { name: "Retry the same action" }),
    );
    await waitFor(() =>
      expect(api.publishCreatorScenario).toHaveBeenCalledTimes(2),
    );
    expect(vi.mocked(api.publishCreatorScenario).mock.calls[1][1]).toEqual(
      command,
    );
  });
  it("keeps stale review blocked until latest saved content has been loaded", async () => {
    vi.mocked(api.publishCreatorScenario).mockRejectedValueOnce(
      new ApiClientError("SCENARIO_CONFLICT", "Changed", 409),
    );
    const latest = creatorSnapshot();
    latest.revision = 3;
    latest.draft.revision = 2;
    latest.draft.content.title = "Changed in another tab";
    vi.mocked(api.getCreatorScenario).mockResolvedValue(latest);
    vi.mocked(api.getCreatorReview).mockResolvedValue(creatorPreview(latest));
    renderReview(creatorSnapshot(true, true));
    fireEvent.click(screen.getByRole("button", { name: "Publish scenario" }));
    await screen.findByRole("button", { name: "Reload latest review" });
    expect(
      screen.getByRole("button", { name: "Publish scenario" }),
    ).toBeDisabled();
    fireEvent.click(
      screen.getByRole("button", { name: "Reload latest review" }),
    );
    await screen.findByRole("heading", { name: "Changed in another tab" });
    expect(api.getCreatorReview).toHaveBeenCalledWith(
      creatorId,
      3,
      expect.any(AbortSignal),
    );
    expect(
      screen
        .getAllByRole("checkbox")
        .every((input) => !(input as HTMLInputElement).checked),
    ).toBe(true);
    expect(
      screen.getByRole("button", { name: "Mark reviewed" }),
    ).toBeDisabled();
  });
  it("requires confirmation to unpublish and clears review after withdrawal", async () => {
    renderReview(published());
    const unpublish = screen.getByRole("button", {
      name: "Unpublish scenario",
    });
    fireEvent.click(unpublish);
    expect(api.unpublishCreatorScenario).not.toHaveBeenCalled();
    expect(
      screen.getByRole("dialog", { name: "Unpublish scenario?" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(unpublish).toHaveFocus();
    expect(api.unpublishCreatorScenario).not.toHaveBeenCalled();
    fireEvent.click(unpublish);
    fireEvent.click(screen.getByRole("button", { name: "Confirm unpublish" }));
    await waitFor(() =>
      expect(api.unpublishCreatorScenario).toHaveBeenCalledTimes(1),
    );
    await screen.findByText(/Scenario withdrawn/);
    expect(screen.getByText("0 of 7 checked")).toBeVisible();
    expect(screen.getByRole("button", { name: "Republish" })).toBeDisabled();
    expect(
      screen.queryByRole("link", { name: /View Library/ }),
    ).not.toBeInTheDocument();
  });
  it("keeps an operator hold clear when republishing a corrected scenario", async () => {
    const draft = withdrawn();
    const hold = { hidden: true, reason: "Fix the source", changedAt: when };
    draft.publication.operatorVisibility = hold;
    const reviewed = { ...draft, revision: 5, review: published().review };
    const corrected = published();
    corrected.revision = 6;
    corrected.publication.operatorVisibility = hold;
    vi.mocked(api.reviewCreatorScenario).mockResolvedValue({
      scenario: reviewed,
      replayed: false,
      publishedVersion: null,
    });
    vi.mocked(api.publishCreatorScenario).mockResolvedValue({
      scenario: corrected,
      replayed: false,
      publishedVersion: "creator-1",
    });
    renderReview(draft);
    expect(screen.queryByText(/publish it for new players/)).toBeNull();
    checkAll();
    fireEvent.click(screen.getByRole("button", { name: "Mark reviewed" }));
    await screen.findByRole("button", { name: "This revision is reviewed" });
    fireEvent.click(screen.getByRole("button", { name: "Republish" }));
    await screen.findByText(/Only the operator can restore visibility/);
    expect(screen.getByText("Fix the source")).toBeVisible();
    expect(
      screen.queryByRole("link", { name: "View Library entry" }),
    ).toBeNull();
  });
  it("never announces a recovered publication as visible after another tab withdraws the same draft", async () => {
    vi.mocked(api.publishCreatorScenario).mockResolvedValue({
      scenario: withdrawn(),
      replayed: true,
      publishedVersion: "creator-1",
    });
    renderReview(creatorSnapshot(true, true));
    fireEvent.click(screen.getByRole("button", { name: "Publish scenario" }));
    await screen.findByText(/Withdrawn · Ready for review/);
    expect(screen.queryByText(/now visible/)).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Reload latest review" }),
    ).toBeVisible();
  });
  it("provides a reload path when a recovered command returns newer content", async () => {
    const latest = published();
    latest.revision = 4;
    latest.draft.revision = 2;
    latest.review = null;
    latest.publication.hasUnpublishedChanges = true;
    vi.mocked(api.publishCreatorScenario).mockResolvedValue({
      scenario: latest,
      replayed: true,
      publishedVersion: "creator-1",
    });
    renderReview(creatorSnapshot(true, true));
    fireEvent.click(screen.getByRole("button", { name: "Publish scenario" }));
    await screen.findByRole("button", { name: "Reload latest review" });
    expect(
      screen.queryByLabelText("Preview state marker"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Publish update" }),
    ).toBeDisabled();
  });
  it("clears preview and ignores a late response after identity invalidation", async () => {
    let resolve!: (
      v: Awaited<ReturnType<typeof api.reviewCreatorScenario>>,
    ) => void;
    vi.mocked(api.reviewCreatorScenario).mockImplementation(
      () => new Promise((r) => (resolve = r)),
    );
    renderReview();
    checkAll();
    fireEvent.click(screen.getByRole("button", { name: "Mark reviewed" }));
    act(() => window.dispatchEvent(new Event("wyp:identity-invalidated")));
    await act(async () =>
      resolve({
        scenario: creatorSnapshot(true, true),
        replayed: false,
        publishedVersion: null,
      }),
    );
    expect(
      screen.queryByLabelText("Preview state marker"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Publish scenario" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/creator session has changed/)).toBeInTheDocument();
  });
});
