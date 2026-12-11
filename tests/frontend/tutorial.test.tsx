import { fireEvent, render, screen, within } from "@testing-library/react";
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
    const heading = guide.getByRole("heading", { level: 2 });
    expect(heading).toHaveTextContent(title);
    expect(guide.getByText(`Stop ${index + 1} of 15`)).toBeVisible();
    if (index < titles.length - 1) {
      const picture = guide.getByRole("button", {
        name: /Advance to next stop/,
      });
      expect(heading).toAppearBefore(picture);
      expect(guide.queryByRole("link", { name: "Explore" })).toBeNull();
      await user.click(guide.getByRole("button", { name: "Next stop" }));
    }
  }
  expect(guide.getByRole("link", { name: "Explore" })).toHaveAttribute(
    "href",
    "/library",
  );
  expect(guide.queryByRole("button", { name: "Next stop" })).toBeNull();
  await user.keyboard("{ArrowRight}");
  expect(guide.getByText("Stop 15 of 15")).toBeVisible();
  await user.click(guide.getByRole("button", { name: "Back" }));
  expect(guide.getByText("Stop 14 of 15")).toBeVisible();
});

it("retraces stops with the picture, keyboard and previous arrow", async () => {
  const user = userEvent.setup();
  render(<Tutorial indexable={false} />);
  await user.keyboard("{ArrowLeft}");
  expect(screen.getByText("Stop 1 of 15")).toBeVisible();
  await user.click(
    screen.getByRole("button", { name: /Advance to next stop/ }),
  );
  expect(screen.getByText("Stop 2 of 15")).toBeVisible();
  await user.keyboard("{ArrowRight}");
  expect(screen.getByText("Stop 3 of 15")).toBeVisible();
  const crop = screen.getByLabelText("Close-up of Use the playback controls");
  expect(crop).not.toBeVisible();
  fireEvent.load(
    screen
      .getByRole("button", { name: /Advance to next stop/ })
      .querySelector('img[src="/tutorial/setup-controls.png"]')!,
  );
  expect(crop).not.toBeVisible();
  fireEvent.load(crop.querySelector("img")!);
  expect(crop).toBeVisible();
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

it("reveals the selected frame only when its screenshot loads", async () => {
  const user = userEvent.setup();
  render(<Tutorial indexable={false} />);
  const picture = screen.getByRole("button", { name: /Advance to next stop/ });
  const first = picture.querySelector('img[src="/tutorial/library.png"]')!;
  expect(screen.queryByText("1")).toBeNull();
  await user.click(picture);
  expect(screen.getByText("Start the attempt")).toBeVisible();
  fireEvent.load(first);
  expect(screen.queryByText("1")).toBeNull();
  expect(screen.queryByText("2")).toBeNull();
  fireEvent.load(picture.querySelector('img[src="/tutorial/start.png"]')!);
  expect(screen.getByText("2")).toBeVisible();
});

it("loads the next distinct screenshot ahead of navigation and reuses ready pictures", async () => {
  const user = userEvent.setup();
  render(<Tutorial indexable={false} />);
  await user.keyboard("{ArrowRight}{ArrowRight}");
  const picture = screen.getByRole("button", { name: /Advance to next stop/ });
  const setup = picture.querySelector(
    'img[src="/tutorial/setup-controls.png"]',
  )!;
  fireEvent.load(setup);
  const decision = picture.querySelector('img[src="/tutorial/decision.png"]');
  expect(decision).toBeInTheDocument();
  fireEvent.load(decision!);
  expect(decision).not.toBeVisible();
  await user.keyboard("{ArrowRight}");
  expect(setup).toBeVisible();
  expect(screen.getByText("4")).toBeVisible();
  await user.keyboard("{ArrowRight}");
  expect(decision).toBeVisible();
  expect(screen.getByText("5")).toBeVisible();
  await user.keyboard("{ArrowLeft}");
  expect(setup).toBeVisible();
  expect(screen.getByText("4")).toBeVisible();
});

it("keeps the caption and navigation available after a screenshot fails", async () => {
  const user = userEvent.setup();
  render(<Tutorial indexable={false} />);
  const picture = screen.getByRole("button", { name: /Advance to next stop/ });
  fireEvent.error(picture.querySelector("img")!);
  expect(screen.getByText(/You can read the situation/)).toBeVisible();
  expect(screen.queryByText("1")).toBeNull();
  await user.click(picture);
  expect(screen.getByText("Start the attempt")).toBeVisible();
});
