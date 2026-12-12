import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { SessionHistory } from "@/components/sessions/SessionHistory";
import { sessionId, viewer } from "./session-fixtures";

it("shows an unfinished Scenario in its row and identifies each empty row", () => {
  render(
    <SessionHistory
      runs={[]}
      viewerId={viewer.id}
      hasSessions
      scenarios={[
        {
          scenarioId: "bind-clove-smoke-contest",
          sessionId,
          title: "Smoke contest",
          topic: "Timing",
          context: "A smoke fades.",
          players: "TenZ · Bind",
          accessedAt: viewer.createdAt,
          completed: false,
          active: { id: sessionId, revision: 0 },
          replayAvailable: true,
        },
      ]}
    />,
  );
  const progress = screen.getByRole("region", { name: "In progress" });
  expect(
    within(progress).getByRole("link", {
      name: /Resume scenario.*Smoke contest/i,
    }),
  ).toHaveAttribute("href", `/play/${sessionId}`);
  expect(screen.getAllByText(/No playlists/i)).toHaveLength(2);
  expect(screen.getByText(/No scenarios/i)).toBeVisible();
});

it("invites a new player to browse the Library once", () => {
  render(
    <SessionHistory
      runs={[]}
      viewerId={viewer.id}
      hasSessions={false}
      scenarios={[]}
    />,
  );
  expect(
    screen.getByRole("link", { name: /Browse scenarios/ }),
  ).toHaveAttribute("href", "/library");
  expect(screen.queryByRole("heading", { name: "Playlists" })).toBeNull();
});
