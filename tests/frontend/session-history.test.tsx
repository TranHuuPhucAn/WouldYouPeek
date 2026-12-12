import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { replayItem } from "@/app/library/replay-action";
import { SessionHistory } from "@/components/sessions/SessionHistory";
import { sessionId, sessionSummary, viewer } from "./session-fixtures";

vi.mock("@/app/library/replay-action", () => ({ replayItem: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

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

it("resumes a Playlist on final review with every decision saved", () => {
  const run = {
    ...sessionSummary("review"),
    target: { kind: "playlist", playlistId: "training-playlist" } as const,
    title: "Bind rotations",
    answeredCount: 2,
    totalCount: 2,
  };
  render(
    <SessionHistory
      runs={[run]}
      scenarios={[]}
      hasSessions
      viewerId={viewer.id}
    />,
  );
  const progress = within(screen.getByRole("region", { name: "In progress" }));
  expect(progress.getByText("2 of 2 decisions saved")).toBeVisible();
  expect(
    progress.getByRole("link", { name: "Resume playlist · Bind rotations" }),
  ).toHaveAttribute("href", `/play/${sessionId}`);
});

it("offers one Replay for the latest eligible run of a Playlist", () => {
  const run = {
    ...sessionSummary("completed"),
    target: { kind: "playlist", playlistId: "training-playlist" } as const,
    title: "Bind rotations",
  };
  const ended = {
    ...run,
    id: "ended",
    status: "ended" as const,
    createdAt: "2026-12-12T10:00:00Z",
  };
  const earlier = {
    ...run,
    id: "earlier",
    title: "Previous title",
    createdAt: "2026-01-01T00:00:00Z",
  };
  render(
    <SessionHistory
      runs={[ended, earlier, run]}
      scenarios={[]}
      hasSessions
      viewerId={viewer.id}
    />,
  );
  expect(screen.queryByText("Previous title")).toBeNull();
  expect(screen.getAllByText("Bind rotations")).toHaveLength(1);
  expect(
    within(screen.getByRole("region", { name: "Completed" })).getByRole(
      "button",
      { name: "Replay playlist · Bind rotations" },
    ),
  ).toBeVisible();
});

it("keeps the saved Playlist accessible when its publication is withdrawn", async () => {
  const run = {
    ...sessionSummary("completed"),
    target: { kind: "playlist", playlistId: "training-playlist" } as const,
  };
  vi.mocked(replayItem).mockResolvedValue({
    error: "This playlist is no longer available to replay.",
  });
  render(
    <SessionHistory
      runs={[run]}
      scenarios={[]}
      hasSessions
      viewerId={viewer.id}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Replay playlist/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "no longer available",
  );
  expect(
    screen.getByRole("link", { name: "Review saved run" }),
  ).toHaveAttribute("href", `/play/${sessionId}`);
});
