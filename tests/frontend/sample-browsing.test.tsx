import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { it, afterEach, expect, vi } from "vitest";
import { LibraryView } from "@/components/library/LibraryView";
import SampleWorkspace from "@/components/preview/SampleWorkspace";
import { TENZ_PLAYER_ID } from "@/contracts/player";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
afterEach(() => {
  delete document.documentElement.dataset.samplePreview;
  history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
});

it("opens a local sample player and scenario, then returns to the filtered Library without a backend", async () => {
  document.documentElement.dataset.samplePreview = "feature/browsing";
  history.replaceState(null, "", "/library?query=Ten");
  vi.stubGlobal("scrollTo", () => {});
  const user = userEvent.setup();
  render(
    <LibraryView
      view="scenarios"
      query="Ten"
      saved={{ status: "fulfilled", value: null }}
    >
      <SampleWorkspace view="library" query="Ten" />
    </LibraryView>,
  );
  const all = await screen.findByRole("link", {
    name: /View all TenZ scenarios/,
  });
  await user.click(all);
  const grid = await screen.findByRole("region", { name: "TenZ scenarios" });
  await user.click(within(grid).getByRole("link"));
  const panel = await screen.findByRole("dialog", { name: "Scenario preview" });
  expect(location.pathname).toBe("/library/bind-classic-contact");
  expect(within(panel).getByRole("link", { name: "TenZ" })).toHaveAttribute(
    "href",
    `/library/players/${TENZ_PLAYER_ID}?query=Ten`,
  );
  await user.click(
    within(panel).getByRole("button", { name: "Close preview" }),
  );
  await waitFor(() => expect(panel).not.toBeInTheDocument());
  await user.click(screen.getByRole("link", { name: /Back to Library/ }));
  await waitFor(() => expect(all).toHaveFocus());
  expect(location.search).toBe("?query=Ten");
});
