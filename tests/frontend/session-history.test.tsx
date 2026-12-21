import { account as identity, rpc } from "../supabase-boundary";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { SessionHistory } from "@/components/sessions/SessionHistory";
import { sessionId, sessionSummary, viewer } from "./session-fixtures";
import type { HistoryScenario } from "@/contracts/history";

beforeEach(() => {
  identity.mockResolvedValue(viewer);
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const decisions: HistoryScenario[] = Array.from({ length: 9 }, (_, index) => ({
  scenarioId: `smoke-${index}`,
  sessionId: `session-${index}`,
  title: `Smoke timing ${index}`,
  topic: "Timing",
  context: "A smoke fades.",
  players: index < 7 ? "TenZ · Clove · Bind" : "aspas · Jett · Haven",
  editorialOrigin: "curated",
  provenance: "ai",
  accessedAt: new Date(2026, 11, 10 - index).toISOString(),
  completed: index === 8,
  active: null,
  replayAvailable: false,
}));

it("searches saved practice beyond the first cards within each status, including withdrawn decisions", async () => {
  const user = userEvent.setup();
  render(
    <SessionHistory
      viewerId={viewer.id}
      hasSessions
      runs={[]}
      scenarios={decisions}
    />,
  );
  const search = screen.getByRole("searchbox", { name: "Search History" });
  for (const value of ["timing 7", " ASPAS ", "Jett", "haven"]) {
    fireEvent.change(search, { target: { value } });
    expect(screen.getByText("1 scenario")).toBeVisible();
    expect(
      screen.getByRole("link", { name: /Resume scenario/ }),
    ).toHaveAttribute("href", "/play/session-7");
  }
  await user.click(screen.getByRole("tab", { name: "Completed" }));
  expect(
    screen.getByRole("link", { name: /Review saved decision/ }),
  ).toHaveAttribute("href", "/play/session-8?review=smoke-8");
  expect(screen.getByText(/Replay unavailable/)).toBeVisible();
  await user.type(search, "xyz");
  expect(screen.getByText(/no matches/i)).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Clear search" }));
  expect(search).toHaveFocus();
  expect(search).toHaveValue("");
  expect(screen.getByText("Smoke timing 8")).toBeVisible();
});

it("returns by keyboard from an expanded collection to the filtered row", async () => {
  const user = userEvent.setup();
  render(
    <SessionHistory
      viewerId={viewer.id}
      hasSessions
      runs={[]}
      scenarios={decisions}
    />,
  );
  const search = screen.getByRole("searchbox", { name: "Search History" });
  await user.type(search, "clove");
  const expand = screen.getByRole("button", { name: /View all scenarios/i });
  expand.focus();
  await user.keyboard("{Enter}");
  expect(screen.getByRole("button", { name: /Back to History/ })).toHaveFocus();
  expect(screen.getAllByRole("link", { name: /Resume scenario/ })).toHaveLength(
    7,
  );
  expect(screen.getByRole("link", { name: /Smoke timing 6/ })).toHaveAttribute(
    "href",
    "/play/session-6",
  );
  await user.keyboard("{Enter}");
  expect(
    screen.getByRole("button", { name: /View all scenarios/i }),
  ).toHaveFocus();
  expect(search).toHaveValue("clove");
  expect(screen.getByRole("tab", { selected: true })).toHaveTextContent(
    "In progress",
  );
});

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

it("keeps the saved decision available until the player confirms Replay", async () => {
  const user = userEvent.setup();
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
  const replay = screen.getByRole("button", { name: /Replay scenario/ });
  await user.click(replay);
  const warning = screen.getByRole("dialog", {
    name: /clear your saved choice/i,
  });
  expect(warning).toHaveTextContent("Smoke contest");
  expect(within(warning).getByRole("button", { name: "Cancel" })).toHaveFocus();
  await user.tab({ shift: true });
  expect(
    within(warning).getByRole("button", { name: "Clear choice and replay" }),
  ).toHaveFocus();
  await user.tab();
  expect(within(warning).getByRole("button", { name: "Cancel" })).toHaveFocus();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(replay).toHaveFocus();
  await user.click(replay);
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(
    screen.getByRole("link", { name: /Review saved decision/ }),
  ).toBeVisible();
  expect(rpc("replay_library_item")).not.toHaveBeenCalled();

  rpc("replay_library_item").mockResolvedValueOnce({
    error: { message: "SESSION_CONFLICT" },
  });
  await user.click(replay);
  await user.click(
    screen.getByRole("button", { name: "Clear choice and replay" }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Your session changed.",
  );
});

it("starts ordinary Replay immediately and returns to the opener when capacity is dismissed", async () => {
  const user = userEvent.setup();
  const oldest = sessionSummary("review");
  rpc("replay_library_item").mockResolvedValueOnce({
    error: {
      message: "SESSION_LIMIT_REACHED",
      details: JSON.stringify({ activeSession: oldest }),
    },
  });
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
          active: null,
          replayAvailable: true,
        },
      ]}
    />,
  );
  const replay = screen.getByRole("button", { name: /Replay scenario/ });
  await user.click(replay);
  const warning = await screen.findByRole("dialog", { name: /oldest/i });
  expect(warning).toHaveAccessibleDescription(/50 unfinished.*1 saved choice/);
  expect(warning).toHaveTextContent(oldest.title);
  expect(warning).toHaveTextContent(
    new Date(oldest.createdAt).toLocaleString(),
  );
  expect(
    within(warning).getByRole("link", { name: "To History" }),
  ).toHaveFocus();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(replay).toHaveFocus();
});

it("drops an open Replay warning when a newer decision replaces the displayed one", async () => {
  const user = userEvent.setup();
  function history(revision: number) {
    return (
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
            active: { id: sessionId, revision },
            replayAvailable: true,
          },
        ]}
      />
    );
  }
  const view = render(history(1));
  await user.click(screen.getByRole("button", { name: /Replay scenario/ }));
  expect(screen.getByRole("dialog")).toBeVisible();
  view.rerender(history(3));
  expect(screen.queryByRole("dialog")).toBeNull();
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
    target: {
      kind: "playlist",
      playlistId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    } as const,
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
    times.forEach((time, index) =>
      expect(time).toHaveAccessibleName(runs[index].accessedAt),
    );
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
    target: {
      kind: "playlist",
      playlistId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    } as const,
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
    target: {
      kind: "playlist",
      playlistId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    } as const,
  };
  rpc("replay_library_item").mockResolvedValue({
    error: { message: "PLAYLIST_UNAVAILABLE" },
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
    target: {
      kind: "playlist",
      playlistId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    } as const,
    title: "Early rotations",
    mapsAndAgents: ["Bind", "Clove"],
    playlist: {
      publicationVersion: "original",
      players: [{ id: "tenz", displayName: "TenZ" }],
      credit: { kind: "creator" as const, displayName: "Coach" },
    },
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
  const search = screen.getByRole("searchbox", { name: "Search History" });
  for (const value of ["rotations", "tenz", "bind", "Clove"]) {
    fireEvent.change(search, { target: { value } });
    expect(screen.getByText("1 playlist")).toBeVisible();
  }
  expect(screen.queryByRole("button", { name: /Replay playlist/ })).toBeNull();
  expect(
    screen.getByText(/Replay unavailable.*no longer available/i),
  ).toBeVisible();
  expect(screen.getByRole("link", { name: /Review playlist/ })).toHaveAttribute(
    "href",
    `/play/${sessionId}`,
  );
});
