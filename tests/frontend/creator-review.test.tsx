import { endpoint } from "./http-boundary";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CreatorReview } from "@/components/creator/CreatorReview";
import type * as api from "@/lib/client/creator-api";
import { ApiClientError } from "@/lib/client/api-response";
import {
  creatorSnapshot,
  creatorPreview,
  creatorId,
  reviewId,
  allChecked,
  when,
} from "./creator-fixtures";
vi.mock("@/components/challenge/YouTubeScenarioPlayer", () => ({
  YouTubeScenarioPlayer: ({ onComplete }: { onComplete: () => void }) => (
    <button onClick={onComplete}>Reach Decision Point</button>
  ),
}));
const path = `/api/creator/scenarios/${creatorId}`;
const readDraft = endpoint("GET", path);
const review = endpoint("POST", path + "/review");
const publish = endpoint("POST", path + "/publish");
const withdraw = endpoint("POST", path + "/unpublish");
const previewRequest = endpoint("GET", path + "/review");
beforeEach(() => {
  review.mockReset().mockResolvedValue({
    scenario: creatorSnapshot(true, true),
    replayed: false,
    publishedVersion: null,
  });
  publish.mockReset().mockResolvedValue({
    scenario: published(),
    replayed: false,
    publishedVersion: "creator-1",
  });
  withdraw.mockReset().mockResolvedValue({
    scenario: withdrawn(),
    replayed: false,
    publishedVersion: null,
  });
  readDraft.mockReset().mockResolvedValue(creatorSnapshot());
  previewRequest.mockReset().mockResolvedValue(creatorPreview());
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
    expect(review).not.toHaveBeenCalled();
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
    fireEvent.click(
      screen.getByRole("button", { name: "Reach Decision Point" }),
    );
    const choice = creatorPreview().challenge.options[0].label;
    fireEvent.click(screen.getByRole("radio", { name: choice }));
    fireEvent.click(mark);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "This revision is reviewed" }),
      ).toBeInTheDocument(),
    );
    expect(review.mock.lastCall?.[0]).toEqual({
      requestId: expect.any(String),
      expectedRevision: 1,
      checklist: allChecked(),
    });
    expect(screen.getByRole("radio", { name: choice })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Publish scenario" }));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    expect(publish.mock.lastCall?.[0]).toEqual({
      requestId: expect.any(String),
      expectedRevision: 2,
      reviewId,
    });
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
      screen.queryByRole("region", { name: "Creator Preview" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Mark reviewed" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Publish scenario" }),
    ).toBeDisabled();
  });
  it("recovers a lost publication response using the same UUID and review receipt", async () => {
    publish.mockRejectedValueOnce(new Error("Lost reply"));
    renderReview(creatorSnapshot(true, true));
    fireEvent.click(screen.getByRole("button", { name: "Publish scenario" }));
    await screen.findByRole("button", { name: "Retry the same action" });
    const command = publish.mock.calls[0][0];
    expect(
      screen.getByRole("button", { name: "Publish scenario" }),
    ).toBeDisabled();
    fireEvent.click(
      screen.getByRole("button", { name: "Retry the same action" }),
    );
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(2));
    expect(publish.mock.calls[1][0]).toEqual(command);
  });
  it("keeps stale review blocked until latest saved content has been loaded", async () => {
    publish.mockRejectedValueOnce(
      new ApiClientError("SCENARIO_CONFLICT", "Changed", 409),
    );
    const latest = creatorSnapshot();
    latest.revision = 3;
    latest.draft.revision = 2;
    latest.draft.content.title = "Changed in another tab";
    readDraft.mockResolvedValue(latest);
    previewRequest.mockResolvedValue(creatorPreview(latest));
    renderReview(creatorSnapshot(true, true));
    fireEvent.click(screen.getByRole("button", { name: "Publish scenario" }));
    await screen.findByRole("button", { name: "Reload latest review" });
    expect(
      screen.getByRole("button", { name: "Publish scenario" }),
    ).toBeDisabled();
    fireEvent.click(
      screen.getByRole("button", { name: "Reload latest review" }),
    );
    await screen.findAllByRole("heading", { name: "Changed in another tab" });
    expect(previewRequest.mock.lastCall?.[1].get("revision")).toBe("3");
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
    expect(withdraw).not.toHaveBeenCalled();
    expect(
      screen.getByRole("dialog", { name: "Unpublish scenario?" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(unpublish).toHaveFocus();
    expect(withdraw).not.toHaveBeenCalled();
    fireEvent.click(unpublish);
    fireEvent.click(screen.getByRole("button", { name: "Confirm unpublish" }));
    await waitFor(() => expect(withdraw).toHaveBeenCalledTimes(1));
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
    review.mockResolvedValue({
      scenario: reviewed,
      replayed: false,
      publishedVersion: null,
    });
    publish.mockResolvedValue({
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
    publish.mockResolvedValue({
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
    publish.mockResolvedValue({
      scenario: latest,
      replayed: true,
      publishedVersion: "creator-1",
    });
    renderReview(creatorSnapshot(true, true));
    fireEvent.click(screen.getByRole("button", { name: "Publish scenario" }));
    await screen.findByRole("button", { name: "Reload latest review" });
    expect(
      screen.queryByRole("region", { name: "Creator Preview" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Publish update" }),
    ).toBeDisabled();
  });
  it("clears preview and ignores a late response after identity invalidation", async () => {
    let resolve!: (
      v: Awaited<ReturnType<typeof api.reviewCreatorScenario>>,
    ) => void;
    review.mockImplementation(() => new Promise((r) => (resolve = r)));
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
      screen.queryByRole("region", { name: "Creator Preview" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Publish scenario" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/creator session has changed/)).toBeInTheDocument();
  });
});
