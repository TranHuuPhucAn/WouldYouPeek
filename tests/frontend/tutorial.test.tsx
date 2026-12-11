import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import Tutorial from "@/pages/tutorial";

it("opens directly on the Scenario Card and follows TenZ through the Debrief", async () => {
  const user = userEvent.setup();
  render(<Tutorial indexable={false} />);
  const guide = within(screen.getByRole("main"));
  expect(guide.queryByRole("tablist")).not.toBeInTheDocument();
  const titles = [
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
  ];
  for (const [index, title] of titles.entries()) {
    expect(guide.getByRole("heading", { level: 2 })).toHaveTextContent(title);
    expect(guide.getByText(`Stop ${index + 1} of 15`)).toBeVisible();
    if (index < titles.length - 1) {
      expect(guide.queryByRole("link", { name: "Explore" })).toBeNull();
      await user.click(guide.getByRole("button", { name: "Next stop" }));
    }
  }
  expect(guide.getByRole("link", { name: "Explore" })).toHaveAttribute(
    "href",
    "/library",
  );
  expect(guide.getByRole("button", { name: "Next stop" })).toBeDisabled();
});

it("retraces stops with the picture, keyboard and previous arrow", async () => {
  const user = userEvent.setup();
  render(<Tutorial indexable={false} />);
  await user.keyboard("{ArrowLeft}");
  expect(screen.getByText("Stop 1 of 15")).toBeVisible();
  await user.click(screen.getByRole("img", { name: /Library card/ }));
  expect(screen.getByText("Stop 2 of 15")).toBeVisible();
  await user.keyboard("{ArrowRight}");
  expect(screen.getByText("Stop 3 of 15")).toBeVisible();
  screen
    .getByRole("region", {
      name: /Close-up of Use the playback controls/,
      hidden: true,
    })
    .focus();
  await user.keyboard("{ArrowLeft}");
  expect(screen.getByText("Stop 2 of 15")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Previous stop" }));
  expect(screen.getByText("Stop 1 of 15")).toBeVisible();
});
