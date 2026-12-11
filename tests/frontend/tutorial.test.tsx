import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import Tutorial from "@/pages/tutorial";

it("opens directly on the Scenario Card and follows TenZ through the Debrief", () => {
  render(<Tutorial indexable={false} />);
  const guide = within(screen.getByRole("main"));
  expect(guide.queryByRole("tablist")).not.toBeInTheDocument();
  expect(
    guide
      .getAllByRole("heading", { level: 2 })
      .map((heading) => heading.textContent),
  ).toEqual([
    "Open the Scenario Card",
    "Start the attempt",
    "Use the playback controls",
    "Watch the Setup",
    "Read the Decision Point",
    "Select an answer",
    "Lock in your call",
    "Watch the Continuation",
    "Read the result",
    "Continue to the Debrief",
    "Read the reasoning",
    "Explore other choices",
    "Revisit the play",
    "Finish the session",
    "You’re ready to practice making your own calls.",
  ]);
});
