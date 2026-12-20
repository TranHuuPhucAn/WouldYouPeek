import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { listLibraryScenarios } from "@/lib/client/library-api";
import { SessionHistory } from "@/components/sessions/SessionHistory";
import LibraryPlaylistsPage from "@/app/library/playlists/page";
import LibraryPage from "@/app/library/page";
import LoadingLibrary from "@/app/library/loading";
import LoadingPlaylists from "@/app/library/playlists/loading";
import ScenarioPage from "@/app/library/[scenarioId]/page";
import PlayerPage from "@/app/library/players/[playerId]/page";
import PlayerUnavailable from "@/app/library/players/[playerId]/not-found";
import DemoPage from "@/app/demo/page";
import PlayPage from "@/app/play/page";
import SignInPage from "@/app/(auth)/sign-in/page";
import SignUpPage from "@/app/(auth)/sign-up/page";
import CheckEmailPage from "@/app/(auth)/check-email/page";
import ConfirmEmailPage from "@/app/auth/confirm-email/page";
import { getCurrentAccount } from "@/server/auth/guards";
import {
  getPlayers,
  getPlayer,
  getPlayerCounts,
} from "@/server/players/service";
import { preview as playlistPreview } from "./playlist-fixtures";
import { listPublishedPlaylists } from "@/server/playlists/service";
import { replayItem } from "@/app/library/replay-action";
import { getLibrary, getLibraryScenario } from "@/server/library/service";
import { getScenarioHistory } from "@/server/training/history";
import { getActiveSessionSummary } from "@/server/training/service";
import { TENZ_PLAYER_ID } from "@/contracts/player";
import { ApiError } from "@/server/http";
import { libraryEntry, selectedSnapshot } from "./creator-fixtures";
import { sessionSummary, viewer } from "./session-fixtures";
vi.mock("@/lib/client/library-api", async (original) => ({
  ...(await original<typeof import("@/lib/client/library-api")>()),
  listLibraryScenarios: vi.fn(),
}));
vi.mock("@/app/library/replay-action", () => ({ replayItem: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/challenge", () => ({
  getAuthChallengeConfig: () => ({ kind: "none" }),
}));
const navigate = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: navigate, refresh: vi.fn() }),
  redirect: (destination: string) => {
    throw new Error(`REDIRECT:${destination}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("@/server/auth/guards", () => ({ getCurrentAccount: vi.fn() }));
vi.mock("@/server/players/service", () => ({
  getPlayers: vi.fn(),
  getPlayerCounts: vi.fn(),
  getPlayer: vi.fn(),
}));
vi.mock("@/server/playlists/service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/playlists/service")>()),
  listPublishedPlaylists: vi.fn(),
}));
vi.mock("@/server/library/service", () => ({
  getLibrary: vi.fn(),
  getLibraryScenario: vi.fn(),
}));
vi.mock("@/server/training/history", () => ({ getScenarioHistory: vi.fn() }));
vi.mock("@/server/training/service", () => ({
  getActiveSessionSummary: vi.fn(),
  getSession: vi.fn(),
}));
vi.mock("@/components/auth/SignInForm", () => ({
  SignInForm: ({ returnTo }: { returnTo: string }) => <p>{returnTo}</p>,
}));
vi.mock("@/components/auth/SignUpForm", () => ({
  SignUpForm: ({ returnTo }: { returnTo: string }) => <p>{returnTo}</p>,
}));
vi.mock("@/components/auth/ResendVerificationForm", () => ({
  ResendVerificationForm: ({ returnTo }: { returnTo: string }) => (
    <p>{returnTo}</p>
  ),
}));
it("puts a keyboard route back to Library first for an unavailable player", async () => {
  const user = userEvent.setup();
  render(<PlayerUnavailable />);
  expect(screen.getByRole("heading")).toHaveTextContent("Player unavailable");
  await user.tab();
  expect(screen.getByRole("link", { name: "Back to Library" })).toHaveFocus();
  expect(screen.getByRole("link", { name: "Back to Library" })).toHaveAttribute(
    "href",
    "/library",
  );
});
const page = (query?: string) =>
  LibraryPage({ searchParams: Promise.resolve({ query }) });
beforeEach(() => {
  vi.mocked(getCurrentAccount).mockReset().mockResolvedValue(null);
  vi.mocked(getPlayers)
    .mockReset()
    .mockResolvedValue({
      players: [
        {
          player: libraryEntry().player,
          scenarioCount: 1,
          scenarios: [libraryEntry()],
        },
      ],
      nextCursor: null,
    });
  vi.mocked(getPlayerCounts).mockResolvedValue({
    scenarioCount: 1,
    playlistCount: 1,
  });
  vi.mocked(getPlayer).mockReset().mockResolvedValue(libraryEntry().player);
  vi.mocked(listPublishedPlaylists)
    .mockReset()
    .mockResolvedValue({ playlists: [playlistPreview()], nextCursor: null });
  vi.mocked(getLibrary)
    .mockReset()
    .mockResolvedValue({ scenarios: [libraryEntry()], nextCursor: null });
  vi.mocked(getActiveSessionSummary)
    .mockReset()
    .mockResolvedValue(sessionSummary());
});
describe("public Library and compatibility pages", () => {
  it("offers one Resume shortcut and keeps Replay in History", async () => {
    vi.mocked(getCurrentAccount).mockResolvedValue(viewer);
    render(await page());
    const shortcuts = screen.getAllByRole("link", { name: /^Resume/ });
    expect(shortcuts).toHaveLength(1);
    expect(shortcuts[0]).toHaveAttribute(
      "href",
      `/play/${sessionSummary().id}`,
    );
    expect(
      screen.queryByRole("navigation", { name: "Active Scenarios" }),
    ).toBeNull();
    expect(screen.queryByRole("region", { name: /Replay/ })).toBeNull();
  });
  it("offers Resume in a passive preview over Library for the owner's saved attempt", async () => {
    const scenario = libraryEntry();
    const session = selectedSnapshot();
    vi.mocked(getLibraryScenario).mockResolvedValue(scenario);
    vi.mocked(getCurrentAccount).mockResolvedValue(viewer);
    vi.mocked(getScenarioHistory).mockResolvedValue({
      runs: [],
      hasSessions: true,
      scenarios: [
        {
          ...scenario,
          scenarioId: scenario.id,
          sessionId: session.id,
          completed: false,
          players: scenario.player.displayName,
          accessedAt: session.createdAt,
          replayAvailable: true,
          active: null,
        },
      ],
    });
    const open = (scenarioId = scenario.id) =>
      ScenarioPage({ params: Promise.resolve({ scenarioId }) });
    const resume = render(await open(scenario.id.toUpperCase()));
    expect(screen.getByRole("heading", { name: "Library" })).toBeVisible();
    const preview = within(
      screen.getByRole("dialog", { name: "Scenario preview" }),
    );
    expect(
      preview.getByRole("link", { name: "Resume scenario" }),
    ).toHaveAttribute("href", `/play/${session.id}`);
    expect(screen.queryByRole("button", { name: "Play setup" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Start Scenario" })).toBeNull();
    resume.unmount();
    vi.mocked(getCurrentAccount).mockResolvedValue({
      ...viewer,
      emailVerified: false,
    });
    render(await open());
    expect(
      screen.getByRole("link", { name: "Verify email to start" }),
    ).toHaveAttribute(
      "href",
      `/check-email?returnTo=${encodeURIComponent(`/library/${scenario.id}`)}`,
    );
  });

  it("lets a player review the saved decision before confirming a Replay that clears it", async () => {
    const user = userEvent.setup();
    const scenario = libraryEntry();
    const session = selectedSnapshot();
    vi.mocked(getLibraryScenario).mockResolvedValue(scenario);
    vi.mocked(getCurrentAccount).mockResolvedValue(viewer);
    vi.mocked(getScenarioHistory).mockResolvedValue({
      runs: [],
      hasSessions: true,
      scenarios: [
        {
          ...scenario,
          scenarioId: scenario.id,
          sessionId: session.id,
          completed: true,
          reviewRevision: 2,
          players: scenario.player.displayName,
          accessedAt: session.createdAt,
          replayAvailable: true,
          active: { id: session.id, revision: 2 },
        },
      ],
    });
    render(
      await ScenarioPage({
        params: Promise.resolve({ scenarioId: scenario.id }),
      }),
    );
    const preview = screen.getByRole("dialog", { name: "Scenario preview" });
    expect(
      within(preview).getByRole("link", { name: "Review decision" }),
    ).toHaveAttribute(
      "href",
      `/play/${session.id}?review=${scenario.id}&reviewRevision=2`,
    );
    const replay = within(preview).getByRole("button", {
      name: "Replay scenario",
    });
    await user.click(replay);
    expect(
      screen.getByRole("dialog", { name: "Clear your saved choice?" }),
    ).toBeVisible();
    await user.keyboard("{Escape}");
    expect(preview).toBeVisible();
    expect(replay).toHaveFocus();
  });
  it("keeps the collection, typed search and focus on return from a shareable preview", async () => {
    const user = userEvent.setup();
    const scenario = libraryEntry();
    vi.mocked(getLibraryScenario).mockResolvedValue(scenario);
    window.history.replaceState(null, "", "/library?query=TenZ");
    render(await page("TenZ"));
    const search = screen.getByRole("searchbox");
    await user.type(search, " on Bind");
    const card = screen.getByRole("link", { name: scenario.title });
    await user.click(card);
    const preview = await screen.findByRole("dialog", {
      name: "Scenario preview",
    });
    expect(location.pathname).toBe(`/library/${scenario.id}`);
    expect(
      within(preview).getByRole("heading", { name: scenario.title }),
    ).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(preview).not.toBeInTheDocument());
    expect(search).toHaveValue("TenZ on Bind");
    expect(location.pathname + location.search).toBe("/library?query=TenZ");
    expect(card).toHaveFocus();
    window.history.replaceState(null, "", "/");
  });
  it("keeps started and untouched cards together when a returning player searches", async () => {
    vi.mocked(getCurrentAccount).mockResolvedValue(viewer);
    const touched = libraryEntry();
    const untouched = { ...touched, id: "unseen", title: "Unseen decision" };
    vi.mocked(getPlayers).mockImplementation(async (filters) => {
      const scenarios = filters?.untouched ? [untouched] : [touched, untouched];
      return {
        players: [
          {
            player: touched.player,
            scenarios,
            scenarioCount: scenarios.length,
          },
        ],
        nextCursor: null,
      };
    });
    vi.mocked(listPublishedPlaylists).mockImplementation(
      async ({ untouched: untouchedOnly } = {}) => ({
        playlists: untouchedOnly ? [] : [playlistPreview()],
        nextCursor: null,
      }),
    );
    render(await page("TenZ"));
    const explore = within(screen.getByRole("region", { name: "Explore" }));
    expect(explore.getByRole("link", { name: untouched.title })).toBeVisible();
    expect(explore.getByRole("link", { name: touched.title })).toBeVisible();
    expect(
      explore.queryByRole("link", { name: playlistPreview().title }),
    ).toBeNull();
  });
  it.each([false, true])(
    "keeps Playlist Replay confirmation in History (fully answered: %s)",
    async (fullyAnswered) => {
      const user = userEvent.setup();
      const playlist = playlistPreview();
      const active = {
        id: sessionSummary().id,
        title: "Five decisions",
        revision: 4,
        fullyAnswered,
      };
      vi.mocked(replayItem)
        .mockReset()
        .mockResolvedValueOnce({ active })
        .mockResolvedValueOnce({ active })
        .mockResolvedValue({ sessionId: "fresh-session" });
      render(
        <SessionHistory
          runs={[
            {
              ...sessionSummary("completed"),
              accessedAt: "2026-12-12T00:00:01Z",
              target: { kind: "playlist", playlistId: playlist.id },
              description: playlist.description,
              replayAvailable: true,
              title: playlist.title,
            },
          ]}
          scenarios={[]}
          hasSessions
          viewerId={viewer.id}
        />,
      );
      const section = within(
        screen.getByRole("tabpanel", { name: "Completed" }),
      );
      const playlistReplay = section.getByRole("button", {
        name: /Replay playlist/,
      });
      playlistReplay.focus();
      await user.keyboard("{Enter}");
      expect(
        await section.findByRole("link", { name: "Resume current session" }),
      ).toHaveAttribute("href", `/play/${active.id}`);
      fireEvent.click(section.getByRole("button", { name: "Cancel" }));
      expect(
        section.queryByRole("link", { name: "Resume current session" }),
      ).toBeNull();
      expect(replayItem).toHaveBeenCalledTimes(1);
      fireEvent.click(playlistReplay);
      fireEvent.click(
        await section.findByRole("button", {
          name: fullyAnswered
            ? "Finish session and replay"
            : "End session and replay",
        }),
      );
      await waitFor(() =>
        expect(navigate).toHaveBeenCalledWith("/play/fresh-session"),
      );
      expect(replayItem).toHaveBeenLastCalledWith(
        viewer.id,
        "playlist",
        playlist.id,
        expect.any(String),
        { id: active.id, revision: 4 },
      );
    },
  );
  it("lets a guest browse beyond a player’s initial previews inside Explore", async () => {
    const first = libraryEntry();
    const later = {
      ...first,
      id: "another-scenario",
      title: "Another decision",
    };
    vi.mocked(getPlayers).mockResolvedValue({
      players: [
        {
          player: first.player,
          scenarioCount: 2,
          scenarios: [first],
          nextCursor: "more",
        },
      ],
      nextCursor: null,
    });
    vi.mocked(listLibraryScenarios).mockResolvedValue({
      scenarios: [first, later],
      nextCursor: null,
    });
    render(await page());
    fireEvent.click(screen.getByRole("button", { name: "Next TenZ scenario" }));
    expect(
      await screen.findByRole("link", { name: later.title }),
    ).toHaveAttribute("href", "/library/another-scenario");
    expect(screen.getAllByRole("link", { name: first.title })).toHaveLength(1);
  });
  it("carries an edited alias to the other Library tab before submitting the form", async () => {
    render(await page());
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "side lane" },
    });
    expect(screen.getByRole("link", { name: "Playlists" })).toHaveAttribute(
      "href",
      "/library/playlists?query=side%20lane",
    );
  });
  it("lets a player browse a Playlist on its tab and its featured players by keyboard", async () => {
    const user = userEvent.setup();
    const playlist = playlistPreview();
    vi.mocked(getCurrentAccount).mockResolvedValue(viewer);
    render(await LibraryPlaylistsPage({ searchParams: Promise.resolve({}) }));
    const heading = screen.getByRole("heading", { name: playlist.title });
    const card = within(heading.closest("article")!);
    expect(card.getByText("Creator playlist")).toBeVisible();
    expect(card.getByText("2 decisions")).toBeVisible();
    expect(card.getByText(playlist.description)).toBeVisible();
    expect(card.getByText("By Coach Example")).toBeVisible();
    const titleLink = card.getByRole("link", { name: playlist.title });
    titleLink.focus();
    for (const player of playlist.players) {
      await user.tab();
      const playerLink = card.getByRole("link", { name: player.displayName });
      expect(playerLink).toHaveFocus();
      expect(playerLink).toHaveAttribute(
        "href",
        `/library/players/${player.id}?view=playlists`,
      );
    }
    await user.tab();
    const action = card.getByRole("link", { name: "Open playlist →" });
    expect(action).toHaveFocus();
    expect(action).toHaveAttribute("href", `/library/playlists/${playlist.id}`);
  });
  it.each([null, viewer])(
    "opens Explore first for a player without sessions %#",
    async (account) => {
      vi.mocked(getCurrentAccount).mockResolvedValue(account);
      vi.mocked(getActiveSessionSummary).mockResolvedValue(null);
      render(await page("TenZ"));
      expect(
        screen.getByRole("heading", { level: 1, name: "Library" }),
      ).toBeVisible();
      expect(
        screen.getByRole("link", { name: libraryEntry().title }),
      ).toHaveAttribute("href", `/library/${libraryEntry().id}`);
      expect(screen.getByRole("link", { name: "Scenarios" })).toHaveAttribute(
        "aria-current",
        "page",
      );
      expect(screen.getByRole("link", { name: "Playlists" })).toHaveAttribute(
        "href",
        "/library/playlists?query=TenZ",
      );
      expect(
        screen.queryByRole("link", { name: playlistPreview().title }),
      ).toBeNull();
    },
  );
  it.each([null, { ...viewer, emailVerified: false }])(
    "shows the catalogue without private progress for visitor %#",
    async (account) => {
      vi.mocked(getCurrentAccount).mockResolvedValue(account);
      render(await page("TenZ"));
      expect(screen.getByRole("heading", { name: "Library" })).toBeVisible();
      expect(
        screen.getByRole("link", { name: libraryEntry().title }),
      ).toBeVisible();
      expect(
        screen.queryByRole("region", { name: "Saved session" }),
      ).toBeNull();
      expect(screen.getByRole("searchbox")).toHaveValue("TenZ");
      expect(screen.queryByRole("navigation", { name: "Progress" })).toBeNull();
    },
  );
  it("includes only the signed-in learner's saved session and keeps public results when that read fails", async () => {
    vi.mocked(getCurrentAccount).mockResolvedValue(viewer);
    const rendered = render(await page());
    expect(screen.getByRole("region", { name: "Saved session" })).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Resume session" }),
    ).toHaveAttribute("href", `/play/${sessionSummary().id}`);
    rendered.unmount();
    vi.mocked(getActiveSessionSummary).mockRejectedValue(
      new Error("Storage offline"),
    );
    render(await page());
    expect(
      screen.getByRole("link", { name: libraryEntry().title }),
    ).toBeVisible();
    expect(screen.getByText(/saved session couldn’t load/)).toHaveTextContent(
      "saved session couldn’t load",
    );
    expect(
      screen.getByRole("button", { name: "Retry saved session" }),
    ).toBeEnabled();
  });
  it("announces which collection is loading without offering placeholder actions", () => {
    const view = render(<LoadingLibrary />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading scenarios");
    view.rerender(<LoadingPlaylists />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading playlists");
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("keeps search and Playlists reachable if Scenarios fail", async () => {
    vi.mocked(getPlayers).mockRejectedValueOnce(new Error("Storage offline"));
    render(await page("TenZ"));
    expect(screen.getByRole("searchbox")).toHaveValue("TenZ");
    expect(screen.getByRole("link", { name: "Playlists" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Retry library" })).toHaveAttribute(
      "href",
      "/library?query=TenZ",
    );
    const retry = screen.getByRole("link", { name: "Retry library" });
    const request = Promise.withResolvers<Response>();
    vi.stubGlobal("fetch", () => request.promise);
    try {
      fireEvent.click(retry);
      expect(retry).toHaveAttribute("aria-busy", "true");
      fireEvent.change(screen.getByRole("searchbox"), {
        target: { value: "new player" },
      });
      request.resolve(
        Response.json({
          players: [
            {
              player: libraryEntry().player,
              scenarioCount: 1,
              scenarios: [libraryEntry()],
              nextCursor: null,
            },
          ],
          nextCursor: null,
        }),
      );
      expect(
        await screen.findByRole("link", { name: libraryEntry().title }),
      ).toBeVisible();
      expect(screen.getByRole("searchbox")).toHaveValue("new player");
      expect(screen.queryByRole("alert")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("shows a real catalogue load failure without substituting demo data", async () => {
    vi.mocked(getPlayers).mockRejectedValue(new Error("Storage offline"));
    vi.mocked(listPublishedPlaylists).mockRejectedValue(
      new Error("Storage offline"),
    );
    render(await page());
    expect(screen.getByRole("alert")).toHaveTextContent(
      "library couldn’t load",
    );
    expect(
      screen.queryByRole("link", { name: libraryEntry().title }),
    ).not.toBeInTheDocument();
  });
  it("shows both complete player counts and the selected progress on a filtered grid", async () => {
    vi.mocked(getCurrentAccount).mockResolvedValue(viewer);
    vi.mocked(getPlayerCounts).mockResolvedValue({
      scenarioCount: 22,
      playlistCount: 2,
    });
    render(
      await PlayerPage({
        params: Promise.resolve({ playerId: TENZ_PLAYER_ID }),
        searchParams: Promise.resolve({ progress: "completed", query: "ten" }),
      }),
    );
    expect(
      screen.getByRole("link", { name: "Scenarios (22)" }),
    ).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Playlists (2)" })).toHaveAttribute(
      "href",
      expect.stringContaining("progress=completed"),
    );
    expect(screen.getByRole("link", { name: "Completed" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(
      screen.getByRole("link", { name: "Back to Library" }),
    ).toHaveAttribute("href", "/library?query=ten&progress=completed");
    expect(
      screen.getByRole("link", { name: libraryEntry().title }),
    ).toHaveAttribute("aria-haspopup", "dialog");
  });
  it("returns from player tabs to the exact filtered Library row and opener", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    window.history.replaceState(
      null,
      "",
      "/library?query=ten&progress=unplayed",
    );
    vi.mocked(getCurrentAccount).mockResolvedValue(viewer);
    render(
      await LibraryPage({
        searchParams: Promise.resolve({ query: "ten", progress: "unplayed" }),
      }),
    );
    const opener = screen.getByRole("link", { name: /View all TenZ/ });
    expect(opener).toHaveAttribute(
      "href",
      `/library/players/${TENZ_PLAYER_ID}?query=ten&progress=unplayed`,
    );
    await user.click(opener);
    await user.click(
      await screen.findByRole("link", { name: "Playlists (1)" }),
    );
    await screen.findByRole("link", { name: playlistPreview().title });
    expect(screen.getByRole("link", { name: "aspas" })).toHaveAttribute(
      "href",
      expect.stringContaining("progress=unplayed&view=playlists"),
    );
    await user.click(screen.getByRole("link", { name: "Back to Library" }));
    await waitFor(() => expect(opener).toHaveFocus());
    expect(screen.getByRole("searchbox")).toHaveValue("ten");
    expect(location.search).toBe("?query=ten&progress=unplayed");
  });
  it("filters a canonical player's page and safely handles missing identities", async () => {
    render(
      await PlayerPage({
        params: Promise.resolve({ playerId: TENZ_PLAYER_ID }),
      }),
    );
    expect(getLibrary).toHaveBeenCalledWith({ playerId: TENZ_PLAYER_ID });
    expect(screen.getByRole("heading", { name: "TenZ" })).toBeVisible();
    vi.mocked(getPlayer).mockResolvedValue(null);
    await expect(
      PlayerPage({ params: Promise.resolve({ playerId: TENZ_PLAYER_ID }) }),
    ).rejects.toThrow("NOT_FOUND");
    vi.mocked(getPlayer).mockRejectedValue(
      new ApiError("INVALID_REQUEST", "Bad id"),
    );
    await expect(
      PlayerPage({ params: Promise.resolve({ playerId: "bad" }) }),
    ).rejects.toThrow("NOT_FOUND");
  });
  it("redirects old demo links to canonical TenZ or Library if absent", async () => {
    await expect(DemoPage()).rejects.toThrow(
      `REDIRECT:/library/players/${TENZ_PLAYER_ID}`,
    );
    expect(getPlayer).toHaveBeenCalledWith(TENZ_PLAYER_ID);
    vi.mocked(getPlayer).mockResolvedValue(null);
    await expect(DemoPage()).rejects.toThrow("REDIRECT:/library");
  });
  it("never starts a session from the legacy play GET, resuming only verified owned progress", async () => {
    await expect(PlayPage()).rejects.toThrow("REDIRECT:/library");
    expect(getActiveSessionSummary).not.toHaveBeenCalled();
    vi.mocked(getCurrentAccount).mockResolvedValue(viewer);
    await expect(PlayPage()).rejects.toThrow(
      `REDIRECT:/play/${sessionSummary().id}`,
    );
    vi.mocked(getActiveSessionSummary).mockResolvedValue(null);
    await expect(PlayPage()).rejects.toThrow("REDIRECT:/library");
  });
});
describe("selected scenario authentication return", () => {
  const returnTo = "/library/tenz-bind-clove-utility-before-contact";
  it("identifies the preview before the player chooses Verify email", async () => {
    const item = libraryEntry();
    vi.mocked(getLibraryScenario).mockResolvedValueOnce(item);
    render(
      await ConfirmEmailPage({
        searchParams: Promise.resolve({
          next: "/library/" + item.id,
          type: "signup",
          token_hash: "a".repeat(64),
        }),
      }),
    );
    expect(screen.getByRole("main")).toHaveTextContent(item.title);
    expect(screen.getByRole("button", { name: "Verify email" })).toBeEnabled();
  });
  it.each([
    [SignInPage, "Sign in"],
    [SignUpPage, "Create account"],
    [CheckEmailPage, "Check your email"],
  ] as const)(
    "names the public scenario on account entry %#",
    async (Page, heading) => {
      const item = libraryEntry();
      vi.mocked(getLibraryScenario).mockResolvedValueOnce(item);
      render(
        await Page({
          searchParams: Promise.resolve({ returnTo: "/library/" + item.id }),
        }),
      );
      expect(screen.getByRole("heading", { name: heading })).toBeVisible();
      expect(screen.getByRole("main")).toHaveTextContent(item.title);
      if (Page === CheckEmailPage)
        expect(screen.getByRole("main")).toHaveTextContent(/inbox.*spam/i);
      expect(screen.getByRole("main")).not.toHaveTextContent(
        /the lab|decision lab/i,
      );
    },
  );
  it("keeps account access available without disclosing a failed publication lookup", async () => {
    vi.mocked(getLibraryScenario).mockRejectedValueOnce(
      new Error("Private draft title"),
    );
    render(await SignInPage({ searchParams: Promise.resolve({ returnTo }) }));
    expect(screen.getByRole("main")).not.toHaveTextContent(
      "Private draft title",
    );
    expect(
      screen.getByRole("link", { name: "Create account" }),
    ).toHaveAttribute(
      "href",
      "/sign-up?returnTo=" + encodeURIComponent(returnTo),
    );
  });
  it.each([
    [SignInPage, "Create account", "/sign-up"],
    [SignUpPage, "Sign in", "/sign-in"],
    [CheckEmailPage, "Sign in", "/sign-in"],
  ] as const)(
    "preserves the exact selected scenario between auth pages %#",
    async (Page, name, destination) => {
      render(await Page({ searchParams: Promise.resolve({ returnTo }) }));
      const link = new URL(
        screen.getByRole("link", { name }).getAttribute("href")!,
        "http://localhost",
      );
      expect(link.pathname).toBe(destination);
      expect(link.searchParams.get("returnTo")).toBe(returnTo);
      expect(screen.getByText(returnTo)).toBeVisible();
    },
  );
});

it("keeps the player search while filtering across Library tabs and clearing an empty selection", async () => {
  vi.mocked(getCurrentAccount).mockResolvedValue(viewer);
  const result = render(await page("side lane"));
  const controls = within(screen.getByRole("navigation", { name: "Progress" }));
  expect(controls.getByRole("link", { name: "All" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  expect(controls.getByRole("link", { name: "Unplayed" })).toHaveAttribute(
    "href",
    "/library?query=side%20lane&progress=unplayed",
  );
  expect(controls.getByRole("link", { name: "In progress" })).toHaveAttribute(
    "href",
    "/library?query=side%20lane&progress=in-progress",
  );
  expect(controls.getByRole("link", { name: "Completed" })).toHaveAttribute(
    "href",
    "/library?query=side%20lane&progress=completed",
  );
  const params = Promise.resolve({ query: "side lane", progress: "completed" });
  vi.mocked(getPlayers).mockResolvedValue({ players: [], nextCursor: null });
  result.rerender(await LibraryPage({ searchParams: params }));
  expect(screen.getByRole("link", { name: "Playlists" })).toHaveAttribute(
    "href",
    "/library/playlists?query=side%20lane&progress=completed",
  );
  expect(screen.getByRole("link", { name: "Clear filter" })).toHaveAttribute(
    "href",
    "/library?query=side%20lane",
  );
  vi.mocked(listPublishedPlaylists).mockResolvedValue({
    playlists: [],
    nextCursor: null,
  });
  result.rerender(await LibraryPlaylistsPage({ searchParams: params }));
  expect(screen.getByRole("link", { name: "Completed" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  expect(screen.getByRole("link", { name: "Clear search" })).toHaveAttribute(
    "href",
    "/library/playlists?progress=completed",
  );
  expect(screen.getByRole("link", { name: "Clear filter" })).toHaveAttribute(
    "href",
    "/library/playlists?query=side%20lane",
  );
  expect(
    new FormData(screen.getByRole("search") as HTMLFormElement).get("progress"),
  ).toBe("completed");
});

it("identifies saved decisions and unfinished playlists without marking unplayed cards", async () => {
  vi.mocked(getCurrentAccount).mockResolvedValue(viewer);
  const entry = libraryEntry();
  vi.mocked(getPlayers).mockResolvedValue({
    players: [
      {
        player: entry.player,
        scenarioCount: 2,
        scenarios: [
          { ...entry, progress: "completed" },
          { ...entry, id: "fresh", title: "Unplayed decision" },
        ],
      },
    ],
    nextCursor: null,
  });
  const result = render(await page());
  expect(
    screen.getByRole("link", { name: entry.title }),
  ).toHaveAccessibleDescription("Completed");
  expect(
    screen.getByRole("link", { name: "Unplayed decision" }),
  ).not.toHaveAccessibleDescription();
  vi.mocked(listPublishedPlaylists).mockResolvedValue({
    playlists: [{ ...playlistPreview(), progress: "in-progress" }],
    nextCursor: null,
  });
  result.rerender(
    await LibraryPlaylistsPage({ searchParams: Promise.resolve({}) }),
  );
  expect(
    screen.getByRole("link", { name: playlistPreview().title }),
  ).toHaveAccessibleDescription("In progress");
});
