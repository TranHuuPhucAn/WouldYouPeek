import type { ComponentProps } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ScenarioPreview } from "@/components/creator/ScenarioPreview";
import { creatorPreview } from "./creator-fixtures";
vi.mock("@/components/challenge/YouTubeScenarioPlayer", () => ({
  YouTubeScenarioPlayer: ({
    mode,
    onComplete,
    playbackKey,
    onPlaybackEvent,
  }: ComponentProps<
    typeof import("@/components/challenge/YouTubeScenarioPlayer").YouTubeScenarioPlayer
  >) => (
    <div data-testid="preview-player" data-mode={mode}>
      <button onClick={onComplete}>Reach Decision Point</button>
      <button
        onClick={() =>
          onPlaybackEvent?.({
            playbackKey: playbackKey!,
            mode,
            type: "complete",
          })
        }
      >
        Finish continuation
      </button>
    </div>
  ),
}));
describe("saved owner preview", () => {
  it("locks a local choice, shows Results, and opens the Debrief on Continue", () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    const p = creatorPreview();
    const { rerender } = render(<ScenarioPreview preview={p} />);
    expect(
      screen.getByRole("region", { name: "Creator Preview" }),
    ).toBeVisible();
    const player = screen.getByRole("group", { name: "Scenario playback" });
    expect(screen.queryByRole("region", { name: "The situation" })).toBeNull();
    expect(
      screen.queryByText(
        p.feedbackByOption[p.challenge.options[0].id].takeaway,
      ),
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Reach Decision Point" }),
    );
    const lock = screen.getByRole("button", { name: /Lock in your call/ });
    expect(lock).toBeDisabled();
    const option = p.challenge.options[1];
    const choice = screen.getByRole("radio", { name: option.label });
    fireEvent.click(choice);
    expect(choice).toBeChecked();
    expect(choice.closest("label")).toHaveClass("is-selected");
    expect(screen.queryByRole("region", { name: "Results" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Replay setup/ }));
    fireEvent.click(
      screen.getByRole("button", { name: "Reach Decision Point" }),
    );
    expect(screen.getByRole("radio", { name: option.label })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: /Lock in your call/ }));
    expect(screen.getByTestId("preview-player")).toHaveAttribute(
      "data-mode",
      "reveal",
    );
    expect(
      screen.queryByRole("region", { name: "Answer feedback" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "The situation" })).toBeNull();
    expect(
      screen.queryByRole("region", { name: "Continuation review" }),
    ).toBeNull();
    fireEvent.click(
      within(player).getByRole("button", { name: "Skip to results" }),
    );
    const results = screen.getByRole("region", { name: "Results" });
    expect(within(results).getByText("You").closest("li")).toHaveTextContent(
      option.label,
    );
    expect(within(results).getByText("Pro").closest("li")).toHaveTextContent(
      p.challenge.options[0].label,
    );
    expect(
      screen.queryByRole("region", { name: "Answer feedback" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Try another choice" }),
    ).toBeNull();
    fireEvent.click(
      within(player).getByRole("button", { name: "Replay continuation" }),
    );
    expect(screen.queryByRole("region", { name: "Results" })).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Finish continuation" }),
    );
    const proceed = within(player).getByRole("button", { name: "Continue" });
    expect(proceed).toBeEnabled();
    fireEvent.click(proceed);
    expect(
      within(screen.getByRole("region", { name: "Results" })).getByRole(
        "button",
        { name: "Continue" },
      ),
    ).toBeDisabled();
    expect(screen.queryByRole("region", { name: "The situation" })).toBeNull();
    const debrief = screen.getByRole("region", { name: "Answer feedback" });
    expect(within(debrief).getByRole("heading", { level: 2 })).toHaveFocus();
    // Marking the same draft reviewed advances the owner revision only.
    rerender(
      <ScenarioPreview
        preview={{ ...p, scenario: { ...p.scenario, revision: 2 } }}
      />,
    );
    expect(
      screen.getByRole("region", { name: "Answer feedback" }),
    ).toBeVisible();
    for (const feedback of p.feedbackByOption[option.id].optionFeedback) {
      expect(within(debrief).getByText(feedback.explanation)).toBeVisible();
    }
    expect(
      screen.getByText(/Different choice from the pro/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText("Deeper reasoning & limitations"));
    expect(
      screen.getByRole("region", { name: "Creator analysis" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(p.feedbackByOption[option.id].takeaway),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Watch setup" }));
    expect(screen.getByTestId("preview-player")).toHaveAttribute(
      "data-mode",
      "review-setup",
    );
    expect(debrief).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Watch continuation" }));
    expect(screen.getByTestId("preview-player")).toHaveAttribute(
      "data-mode",
      "reveal",
    );
    expect(debrief).toBeVisible();
    fireEvent.click(
      screen.getByRole("button", { name: "Finish continuation" }),
    );
    expect(
      within(player).getByRole("button", { name: "Continue" }),
    ).toBeDisabled();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("can try a different option without rewriting or finishing a learner session", () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    const p = creatorPreview();
    render(<ScenarioPreview preview={p} />);
    fireEvent.click(
      screen.getByRole("button", { name: "Reach Decision Point" }),
    );
    fireEvent.click(
      screen.getByRole("radio", {
        name: new RegExp(p.challenge.options[0].label),
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: /Lock in/ }));
    fireEvent.click(
      screen.getByRole("button", { name: "Finish continuation" }),
    );
    const firstResults = screen.getByRole("region", { name: "Results" });
    expect(
      within(firstResults).getByText("You").closest("li"),
    ).toHaveTextContent("Pro");
    fireEvent.click(
      within(firstResults).getByRole("button", { name: "Continue" }),
    );
    fireEvent.click(screen.getByRole("button", { name: /Try another choice/ }));
    expect(
      screen.getByRole("group", { name: "Scenario playback" }),
    ).toHaveFocus();
    expect(screen.getByTestId("preview-player")).toHaveAttribute(
      "data-mode",
      "setup",
    );
    expect(
      screen.queryByText(/Same choice as the pro/),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Results" })).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Reach Decision Point" }),
    );
    for (const radio of screen.getAllByRole("radio")) {
      expect(radio).not.toBeChecked();
    }
    const differentOption = p.challenge.options[1].label;
    fireEvent.click(screen.getByRole("radio", { name: differentOption }));
    fireEvent.click(screen.getByRole("button", { name: /Lock in your call/ }));
    fireEvent.click(
      screen.getByRole("button", { name: "Finish continuation" }),
    );
    const results = screen.getByRole("region", { name: "Results" });
    expect(within(results).getByText("You").closest("li")).toHaveTextContent(
      differentOption,
    );
    expect(
      within(results).getByRole("button", { name: "Continue" }),
    ).toBeEnabled();
    expect(fetcher).not.toHaveBeenCalled();
  });
});
