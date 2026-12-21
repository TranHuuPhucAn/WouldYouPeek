import { account as identity, rpc } from "../supabase-boundary";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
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
import {
  playlistSession,
  preview as playlistPreview,
} from "./playlist-fixtures";
import { TENZ_PLAYER_ID } from "@/contracts/player";
import { libraryEntry, selectedSnapshot } from "./creator-fixtures";
import { sessionSummary, viewer } from "./session-fixtures";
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
  identity.mockReset().mockResolvedValue(null);
  rpc("list_library_players")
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
  rpc("get_library_player_counts").mockResolvedValue({
    scenarioCount: 1,
    playlistCount: 1,
  });
  rpc("get_library_player")
    .mockReset()
    .mockResolvedValue(libraryEntry().player);
  rpc("list_library_playlists")
    .mockReset()
    .mockResolvedValue({ playlists: [playlistPreview()], nextCursor: null });
  rpc("list_library_previews")
    .mockReset()
    .mockResolvedValue({ scenarios: [libraryEntry()], nextCursor: null });
  rpc("get_active_training_session")
    .mockReset()
    .mockResolvedValue(sessionSummary());
});
describe("public Library and compatibility pages", () => {
  it("offers one Resume shortcut and keeps Replay in History", async () => {
    identity.mockResolvedValue(viewer);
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
    rpc("get_library_preview").mockResolvedValue(scenario);
    identity.mockResolvedValue(viewer);
    rpc("get_scenario_history").mockResolvedValue({
      runs: [],
      hasSessions: true,
      scenarios: [
        {
          ...scenario,
          scenarioId: scenario.id,
          sessionId: session.id,
          completed: false,
          reviewRevision: null,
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
    identity.mockResolvedValue({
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
    rpc("get_library_preview").mockResolvedValue(scenario);
    identity.mockResolvedValue(viewer);
    rpc("get_scenario_history").mockResolvedValue({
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
    rpc("get_library_preview").mockResolvedValue(scenario);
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
    expect(within(preview).getByRole("link", { name: "TenZ" })).toHaveAttribute(
      "href",
      `/library/players/${TENZ_PLAYER_ID}?query=TenZ`,
    );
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
    identity.mockResolvedValue(viewer);
    const touched = libraryEntry();
    const untouched = {
      ...touched,
      id: "unseen-item",
      title: "Unseen decision",
    };
    rpc("list_library_players").mockImplementation(async (filters) => {
      const scenarios = filters?.p_untouched
        ? [untouched]
        : [touched, untouched];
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
    rpc("list_library_playlists").mockImplementation(
      async ({ p_untouched: untouchedOnly }) => ({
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
      identity.mockResolvedValue(viewer);
      const fresh = {
        ...playlistSession(),
        id: "00000000-0000-4000-8000-000000000111",
      };
      rpc("replay_library_item").mockImplementation(
        ({ p_active_id, p_revision }) =>
          p_active_id === active.id && p_revision === 4 ? fresh : active,
      );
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
      expect(rpc("replay_library_item")).toHaveBeenCalledTimes(1);
      fireEvent.click(playlistReplay);
      fireEvent.click(
        await section.findByRole("button", {
          name: fullyAnswered
            ? "Finish session and replay"
            : "End session and replay",
        }),
      );
      await waitFor(() =>
        expect(navigate).toHaveBeenCalledWith(`/play/${fresh.id}`),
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
    rpc("list_library_players").mockResolvedValue({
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
    vi.stubGlobal("fetch", async (url: string) =>
      new URL(url, location.href).searchParams.get("query") === "TenZ"
        ? Response.json({
            scenarios: [first, later],
            nextCursor: null,
          })
        : Response.error(),
    );
    render(await page("TenZ"));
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
    identity.mockResolvedValue(viewer);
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
      identity.mockResolvedValue(account);
      rpc("get_active_training_session").mockResolvedValue(null);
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
      identity.mockResolvedValue(account);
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
    identity.mockResolvedValue(viewer);
    const rendered = render(await page());
    expect(screen.getByRole("region", { name: "Saved session" })).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Resume session" }),
    ).toHaveAttribute("href", `/play/${sessionSummary().id}`);
    rendered.unmount();
    rpc("get_active_training_session").mockRejectedValue(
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
    rpc("list_library_players").mockRejectedValueOnce(
      new Error("Storage offline"),
    );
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
    rpc("list_library_players").mockRejectedValue(new Error("Storage offline"));
    rpc("list_library_playlists").mockRejectedValue(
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
    identity.mockResolvedValue(viewer);
    rpc("get_library_player_counts").mockResolvedValue({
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
    identity.mockResolvedValue(viewer);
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
    expect(
      screen.getByRole("link", { name: libraryEntry().title }),
    ).toBeVisible();
    expect(screen.getByRole("heading", { name: "TenZ" })).toBeVisible();
    rpc("get_library_player").mockResolvedValue(null);
    await expect(
      PlayerPage({ params: Promise.resolve({ playerId: TENZ_PLAYER_ID }) }),
    ).rejects.toThrow("NOT_FOUND");
    await expect(
      PlayerPage({ params: Promise.resolve({ playerId: "bad" }) }),
    ).rejects.toThrow("NOT_FOUND");
  });
  it("redirects old demo links to canonical TenZ or Library if absent", async () => {
    await expect(DemoPage()).rejects.toThrow(
      `REDIRECT:/library/players/${TENZ_PLAYER_ID}`,
    );

    rpc("get_library_player").mockResolvedValue(null);
    await expect(DemoPage()).rejects.toThrow("REDIRECT:/library");
  });
  it("never starts a session from the legacy play GET, resuming only verified owned progress", async () => {
    await expect(PlayPage()).rejects.toThrow("REDIRECT:/library");
    expect(rpc("get_active_training_session")).not.toHaveBeenCalled();
    identity.mockResolvedValue(viewer);
    await expect(PlayPage()).rejects.toThrow(
      `REDIRECT:/play/${sessionSummary().id}`,
    );
    rpc("get_active_training_session").mockResolvedValue(null);
    await expect(PlayPage()).rejects.toThrow("REDIRECT:/library");
  });
});
describe("selected scenario authentication return", () => {
  const returnTo = "/library/tenz-bind-clove-utility-before-contact";
  it("identifies the preview before the player chooses Verify email", async () => {
    const item = libraryEntry();
    rpc("get_library_preview").mockResolvedValueOnce(item);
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
      rpc("get_library_preview").mockResolvedValueOnce(item);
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
    rpc("get_library_preview").mockRejectedValueOnce(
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
      const form = screen.getByRole("main").querySelector("form")!;
      expect(new FormData(form).get("returnTo")).toBe(returnTo);
    },
  );
});

it("keeps the player search while filtering across Library tabs and clearing an empty selection", async () => {
  identity.mockResolvedValue(viewer);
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
  rpc("list_library_players").mockResolvedValue({
    players: [],
    nextCursor: null,
  });
  result.rerender(await LibraryPage({ searchParams: params }));
  expect(screen.getByRole("link", { name: "Playlists" })).toHaveAttribute(
    "href",
    "/library/playlists?query=side%20lane&progress=completed",
  );
  expect(screen.getByRole("link", { name: "Clear filter" })).toHaveAttribute(
    "href",
    "/library?query=side%20lane",
  );
  rpc("list_library_playlists").mockResolvedValue({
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
  identity.mockResolvedValue(viewer);
  const entry = libraryEntry();
  rpc("list_library_players").mockResolvedValue({
    players: [
      {
        player: entry.player,
        scenarioCount: 2,
        scenarios: [
          { ...entry, progress: "completed" },
          { ...entry, id: "fresh-item", title: "Unplayed decision" },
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
  rpc("list_library_playlists").mockResolvedValue({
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
