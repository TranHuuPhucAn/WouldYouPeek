import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { replayItem } from "@/app/library/replay-action";
import { SessionHistory } from "@/components/sessions/SessionHistory";
import { sessionId, sessionSummary, viewer } from "./session-fixtures";

vi.mock("@/app/library/replay-action", () => ({ replayItem: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

it("opens In progress with a counted Scenario row and hides empty rows", () => {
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
          editorialOrigin: "curated",
          provenance: "ai",
          accessedAt: viewer.createdAt,
          completed: false,
          active: { id: sessionId, revision: 0 },
          replayAvailable: true,
        },
      ]}
    />,
  );
  expect(screen.getByText("Curated · AI-authored analysis")).toBeVisible();
  const tab = screen.getByRole("tab", { name: "In progress", selected: true });
  const progress = screen.getByRole("tabpanel", { name: "In progress" });
  expect(
    within(progress).getByRole("link", {
      name: /Resume scenario.*Smoke contest/i,
    }),
  ).toHaveAttribute("href", `/play/${sessionId}`);
  expect(within(progress).getByRole("link")).toHaveTextContent(
    "Resume scenario",
  );
  expect(screen.queryByRole("heading", { name: "Playlists" })).toBeNull();
  expect(within(progress).getByText("1 scenario")).toBeVisible();
  fireEvent.keyDown(tab, { key: "ArrowRight" });
  expect(
    screen.getByRole("tab", { name: "Completed", selected: true }),
  ).toHaveFocus();
  expect(screen.queryByText("Smoke contest")).toBeNull();
  expect(screen.getByText(/no completed practice/i)).toBeVisible();
});

it("links to the saved Scenario separately from replacing its attempt", () => {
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
          editorialOrigin: "curated",
          provenance: "ai",
          accessedAt: viewer.createdAt,
          completed: true,
          active: { id: sessionId, revision: 1 },
          replayAvailable: true,
        },
      ]}
    />,
  );
  expect(
    screen.getByRole("link", { name: /Review saved decision/ }),
  ).toHaveAttribute(
    "href",
    `/play/${sessionId}?review=bind-clove-smoke-contest`,
  );
  expect(screen.getByRole("button", { name: /Replay scenario/ })).toBeEnabled();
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

it("opens a saved Playlist decision at its own review revision", () => {
  render(
    <SessionHistory
      viewerId={viewer.id}
      hasSessions
      runs={[]}
      scenarios={[
        {
          scenarioId: "bind-clove-smoke-contest",
          sessionId,
          title: "Smoke contest",
          topic: "Timing",
          context: "A smoke fades.",
          players: "TenZ · Bind",
          editorialOrigin: "curated",
          provenance: "ai",
          accessedAt: viewer.createdAt,
          completed: true,
          active: null,
          replayAvailable: false,
          reviewRevision: 1,
        },
      ]}
    />,
  );
  expect(
    screen.getByRole("link", { name: /Review saved decision/ }),
  ).toHaveAttribute(
    "href",
    `/play/${sessionId}?review=bind-clove-smoke-contest&reviewRevision=1`,
  );
  expect(screen.getByText(/Replay unavailable.*scenario/)).toBeVisible();
});

it("resumes a Playlist on final review with every decision saved", () => {
  const run = {
    ...sessionSummary("review"),
    accessedAt: "2026-12-12T00:00:01Z",
    description: "Read the rotations.",
    replayAvailable: true,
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
  const progress = within(
    screen.getByRole("tabpanel", { name: "In progress" }),
  );
  expect(progress.getByRole("time")).toHaveAttribute(
    "datetime",
    run.accessedAt,
  );
  expect(progress.getByText("2 of 2 decisions saved")).toBeVisible();
  expect(
    progress.getByRole("link", { name: "Resume playlist · Bind rotations" }),
  ).toHaveAttribute("href", `/play/${sessionId}`);
});

it("shows local calendar dates for saved Demo runs and retains the precise time", () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date(2026, 2, 5, 1, 0));
    const runs = [
      new Date(2026, 2, 5, 0, 35),
      new Date(2026, 2, 4, 23, 59),
      new Date(2026, 1, 3, 17, 22),
      new Date(2025, 1, 3, 7, 45),
    ].map((date, index) => ({
      ...sessionSummary("completed"),
      id: "demo-" + index,
      target: { kind: "demo" } as const,
      description: "",
      replayAvailable: false,
      accessedAt: date.toISOString(),
    }));
    render(
      <SessionHistory
        runs={runs}
        scenarios={[]}
        hasSessions
        viewerId={viewer.id}
      />,
    );
    const demos = within(screen.getByRole("region", { name: "Demo runs" }));
    const times = demos.getAllByRole("time");
    expect(times.map((t) => t.textContent)).toEqual([
      "Today · 00:35",
      "Yesterday · 23:59",
      "3 Feb · 17:22",
      "3 Feb 2025 · 07:45",
    ]);
    expect(times[0]).toHaveAttribute("title", runs[0].accessedAt);
    expect(
      demos.getAllByRole("link", { name: /Review session/ })[0],
    ).toHaveAttribute("href", "/play/demo-0");
  } finally {
    vi.useRealTimers();
  }
});

it("offers Replay for a completed Playlist", () => {
  const run = {
    ...sessionSummary("completed"),
    accessedAt: "2026-12-12T00:00:01Z",
    description: "Read the rotations.",
    replayAvailable: true,
    target: { kind: "playlist", playlistId: "training-playlist" } as const,
    title: "Bind rotations",
  };
  render(
    <SessionHistory
      runs={[run]}
      scenarios={[]}
      hasSessions
      viewerId={viewer.id}
    />,
  );
  expect(screen.getByText("Read the rotations.")).toBeVisible();
  expect(
    screen.getByRole("link", { name: "Review playlist · Bind rotations" }),
  ).toHaveAttribute("href", `/play/${sessionId}`);
  expect(screen.getAllByText("Bind rotations")).toHaveLength(1);
  expect(
    within(screen.getByRole("tabpanel", { name: "Completed" })).getByRole(
      "button",
      { name: "Replay playlist · Bind rotations" },
    ),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("tab", { name: "In progress" }));
  expect(screen.getByText(/caught up/i)).toBeVisible();
});

it("keeps the saved Playlist accessible when its publication is withdrawn", async () => {
  const run = {
    ...sessionSummary("completed"),
    accessedAt: "2026-12-12T00:00:01Z",
    description: "Read the rotations.",
    replayAvailable: true,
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
  expect(screen.getByRole("link", { name: /Review playlist/ })).toHaveAttribute(
    "href",
    `/play/${sessionId}`,
  );
});

it("explains Replay unavailability on a withdrawn Playlist without a failed start", () => {
  const run = {
    ...sessionSummary("completed"),
    accessedAt: "2026-12-12T00:00:01Z",
    target: { kind: "playlist", playlistId: "training-playlist" } as const,
    title: "Bind rotations",
    description: "Read the rotations.",
    replayAvailable: false,
  };
  render(
    <SessionHistory
      runs={[run]}
      scenarios={[]}
      hasSessions
      viewerId={viewer.id}
    />,
  );
  expect(screen.queryByRole("button", { name: /Replay playlist/ })).toBeNull();
  expect(
    screen.getByText(/Replay unavailable.*no longer available/i),
  ).toBeVisible();
  expect(screen.getByRole("link", { name: /Review playlist/ })).toHaveAttribute(
    "href",
    `/play/${sessionId}`,
  );
});
