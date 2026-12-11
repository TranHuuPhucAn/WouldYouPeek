import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import Tutorial from "@/pages/tutorial";

it("lets a reader move between the two illustrated guides by keyboard", async () => {
  const user = userEvent.setup();
  render(<Tutorial indexable={false} />);
  const [navigating, scenario] = screen.getAllByRole("tab");
  expect(navigating).toHaveAccessibleName("Navigating");
  expect(navigating).toHaveAttribute("aria-selected", "true");
  expect(scenario).toHaveAccessibleName("Scenario");
  navigating.focus();
  await user.keyboard("{ArrowRight}");
  expect(scenario).toHaveFocus();
  expect(scenario).toHaveAttribute("aria-selected", "true");
  expect(screen.getByRole("tabpanel")).toHaveAccessibleName("Scenario");
  await user.keyboard("{ArrowLeft}");
  expect(navigating).toHaveFocus();
  expect(screen.getByRole("tabpanel")).toHaveAccessibleName("Navigating");
});
