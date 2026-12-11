import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { listLibraryScenarios } from "@/lib/client/library-api";
import LibraryPage from "@/app/library/page";
import ScenarioPage from "@/app/library/[scenarioId]/page";
import PlayerPage from "@/app/library/players/[playerId]/page";
import DemoPage from "@/app/demo/page";
import PlayPage from "@/app/play/page";
import SignInPage from "@/app/(auth)/sign-in/page";
import SignUpPage from "@/app/(auth)/sign-up/page";
import CheckEmailPage from "@/app/(auth)/check-email/page";
import { getCurrentAccount } from "@/server/auth/guards";
import { getPlayers, getPlayer } from "@/server/players/service";
import { preview as playlistPreview } from "./playlist-fixtures";
import { listPublishedPlaylists } from "@/server/playlists/service";
import { replayItem } from "@/app/library/replay-action";
import {
  getActivePlaylistScenarios,
  getReplayItems,
  getLibrary,
  getLibraryScenario,
} from "@/server/library/service";
import { getActiveSessionSummary, getSession } from "@/server/training/service";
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
  getPlayer: vi.fn(),
}));
vi.mock("@/server/playlists/service", () => ({
  listPublishedPlaylists: vi.fn(),
}));
vi.mock("@/server/library/service", () => ({
  getLibrary: vi.fn(),
  getLibraryScenario: vi.fn(),
  getReplayItems: vi.fn(),
  getActivePlaylistScenarios: vi.fn(),
}));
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
const page = (query?: string) =>
  LibraryPage({ searchParams: Promise.resolve({ query }) });
beforeEach(() => {
  vi.mocked(getReplayItems).mockResolvedValue([]);
  vi.mocked(getActivePlaylistScenarios).mockResolvedValue([]);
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
  it("offers a Scenario-specific Resume when a different Playlist was visited last", async () => {
    vi.mocked(getCurrentAccount).mockResolvedValue(viewer);
    const { id, title } = libraryEntry();
    vi.mocked(getActivePlaylistScenarios).mockResolvedValue([{ id, title }]);
    render(await page());
    expect(
      screen.getByRole("link", { name: `Resume ${title}` }),
    ).toHaveAttribute("href", `/library/${id}`);
  });
  it("opens the owner's matching standalone attempt from its Scenario URL", async () => {
    const scenario = libraryEntry();
    const session = selectedSnapshot();
    vi.mocked(getLibraryScenario).mockResolvedValue(scenario);
    vi.mocked(getCurrentAccount).mockResolvedValue(viewer);
    vi.mocked(getSession).mockResolvedValue(session);
    vi.mocked(getActiveSessionSummary).mockImplementation(async (id) =>
      id === scenario.id
        ? {
            ...sessionSummary(),
            id: session.id,
            target: { kind: "scenario", scenarioId: scenario.id },
          }
        : sessionSummary(),
    );
    const open = (scenarioId = scenario.id) =>
      ScenarioPage({ params: Promise.resolve({ scenarioId }) });
    const resume = render(await open(scenario.id.toUpperCase()));
    expect(screen.getByRole("button", { name: "Play setup" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Start Scenario" })).toBeNull();
    resume.unmount();

    vi.mocked(getCurrentAccount).mockResolvedValue({
      ...viewer,
      emailVerified: false,
    });
    render(await open());
    expect(
      screen.getByRole("link", { name: "Start Scenario" }),
    ).toHaveAttribute(
      "href",
      `/check-email?returnTo=${encodeURIComponent(`/library/${scenario.id}`)}`,
    );
  });

  it("shows only untouched cards when a returning player searches Explore", async () => {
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
    expect(explore.queryByRole("link", { name: touched.title })).toBeNull();
    expect(
      explore.queryByRole("link", { name: playlistPreview().title }),
    ).toBeNull();
  });
  it.each([false, true])(
    "opens standalone Replay cards for inspection and keeps the Playlist Replay flow (fully answered: %s)",
    async (fullyAnswered) => {
      vi.mocked(getCurrentAccount).mockResolvedValue(viewer);
      vi.mocked(getReplayItems).mockResolvedValue([
        { kind: "playlist", id: "first", title: "Five decisions" },
        { kind: "scenario", id: "second", title: "Second decision" },
        { kind: "scenario", id: "first", title: "First decision" },
      ]);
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
      render(await page());
      expect(
        screen
          .getAllByRole("heading", { level: 2 })
          .slice(0, 3)
          .map((h) => h.textContent),
      ).toEqual(["Continue Your Sessions", "Replay a Scenario", "Explore"]);
      const section = within(
        screen.getByRole("region", { name: "Replay a Scenario" }),
      );
      expect(section.getAllByText("Scenario", { exact: true })).toHaveLength(2);
      expect(section.getByText("Playlist", { exact: true })).toBeVisible();
      expect(
        section.getByRole("link", { name: "Replay Second decision" }),
      ).toHaveAttribute("href", "/library/second");
      expect(
        section.getByRole("link", { name: "Replay First decision" }),
      ).toHaveAttribute("href", "/library/first");
      const playlistReplay = section.getByRole("button", {
        name: "Replay Five decisions",
      });
      fireEvent.click(playlistReplay);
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
        "first",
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
      players: [{ player: first.player, scenarioCount: 2, scenarios: [first] }],
      nextCursor: null,
    });
    vi.mocked(listLibraryScenarios).mockResolvedValue({
      scenarios: [first, later],
      nextCursor: null,
    });
    render(await page());
    fireEvent.click(
      screen.getByRole("button", { name: "Load more scenarios" }),
    );
    expect(
      await screen.findByRole("link", { name: later.title }),
    ).toHaveAttribute("href", "/library/another-scenario");
    expect(screen.getAllByRole("link", { name: first.title })).toHaveLength(1);
  });
  it.each([null, viewer])(
    "opens Explore first for a player without sessions %#",
    async (account) => {
      vi.mocked(getCurrentAccount).mockResolvedValue(account);
      vi.mocked(getActiveSessionSummary).mockResolvedValue(null);
      render(await page("TenZ"));
      expect(screen.getAllByRole("heading", { level: 2 })[0]).toHaveTextContent(
        "Explore",
      );
      expect(
        screen.getByRole("link", { name: libraryEntry().title }),
      ).toHaveAttribute("href", `/library/${libraryEntry().id}`);
      expect(screen.getByText("Scenario", { exact: true })).toBeVisible();
      expect(screen.getByText(/(?:curated|creator) playlist/i)).toBeVisible();
      expect(
        screen.getByRole("link", { name: playlistPreview().title }),
      ).toHaveAttribute("href", `/library/playlists/${playlistPreview().id}`);
      expect(
        screen.getByRole("link", { name: "View all TenZ scenarios →" }),
      ).toHaveAttribute("href", `/library/players/${libraryEntry().player.id}`);
      expect(listPublishedPlaylists).toHaveBeenCalledWith({
        query: "TenZ",
        untouched: !!account,
      });
    },
  );
  it.each([null, { ...viewer, emailVerified: false }])(
    "serves the catalogue without requesting private progress for visitor %#",
    async (account) => {
      vi.mocked(getCurrentAccount).mockResolvedValue(account);
      render(await page("TenZ"));
      expect(
        screen.getByRole("heading", { name: "Existing scenarios" }),
      ).toBeVisible();
      expect(
        screen.getByRole("link", { name: libraryEntry().title }),
      ).toBeVisible();
      expect(getReplayItems).not.toHaveBeenCalled();
      expect(getPlayers).toHaveBeenCalledWith({
        query: "TenZ",
        untouched: false,
      });
      expect(getActiveSessionSummary).not.toHaveBeenCalled();
    },
  );
  it("includes only the signed-in learner's saved session and keeps public results when that read fails", async () => {
    vi.mocked(getCurrentAccount).mockResolvedValue(viewer);
    const rendered = render(await page());
    expect(screen.getAllByRole("heading", { level: 2 })[0]).toHaveTextContent(
      "Continue Your Sessions",
    );
    expect(
      screen.getByRole("link", { name: "Resume session →" }),
    ).toHaveAttribute("href", `/play/${sessionSummary().id}`);
    rendered.unmount();
    vi.mocked(getActiveSessionSummary).mockRejectedValue(
      new Error("Storage offline"),
    );
    render(await page());
    expect(
      screen.getByRole("link", { name: libraryEntry().title }),
    ).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent(
      "saved session couldn’t load",
    );
  });
  it.each(["Scenarios", "Playlists"])(
    "keeps the other results when %s fail to load",
    async (kind) => {
      const failed = kind === "Scenarios" ? getPlayers : listPublishedPlaylists;
      vi.mocked(failed).mockRejectedValue(new Error("Storage offline"));
      render(await page());
      expect(screen.getByRole("alert")).toHaveTextContent(
        `${kind} couldn’t load.`,
      );
      expect(
        screen.getByRole("link", {
          name:
            kind === "Scenarios"
              ? playlistPreview().title
              : libraryEntry().title,
        }),
      ).toBeVisible();
    },
  );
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
  it.each([
    [SignInPage, "Create an account", "/sign-up"],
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
