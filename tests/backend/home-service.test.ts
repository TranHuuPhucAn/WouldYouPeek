import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountUser } from "@/contracts/auth";
import type { Database } from "@/types/database";
import type { PlaylistPreview } from "@/contracts/playlist";
import type { SessionSummary } from "@/contracts/session";
import { TENZ_PLAYER_ID } from "@/contracts/player";
import { getHomePageData } from "@/server/home/service";
import { snapshot } from "./helpers/session";
import { playlistId, publicationVersion } from "./helpers/playlist";

vi.mock("next/headers", () => ({ cookies: async () => ({}) }));
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: {
      getClaims: async () => ({ data: { claims: { sub: account.id } } }),
      getUser: async () => ({
        data: { user: { ...account, email_confirmed_at: account.createdAt } },
      }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: {
              role: account.role,
              created_at: account.createdAt,
              email_verified_at: account.createdAt,
            },
          }),
        }),
      }),
    }),
    rpc: async (name: Rpc, args?: { p_scenario_id?: string }) => {
      reads.push(name);
      if (name === "get_library_preview" && args?.p_scenario_id !== preferredId)
        return { data: null };
      const data = await responses[name];
      if (data instanceof Error) throw data;
      return { data };
    },
  }),
}));

type Rpc = keyof Database["public"]["Functions"];
const publicReads = [
  "get_library_preview",
  "list_library_players",
  "list_library_playlists",
  "list_library_previews",
];
const verifiedReads = ["get_active_training_session", ...publicReads];
const reads: Rpc[] = [];
let responses: Partial<Record<Rpc, unknown>>;
let account: AccountUser;

const viewer: AccountUser = {
  id: "10000000-0000-4000-8000-000000000001",
  email: "learner@example.test",
  emailVerified: true,
  role: "learner",
  capabilities: ["learn"],
  createdAt: "2026-11-21T00:00:00Z",
};
const preferredId = "bind-clove-smoke-contest";
function previews() {
  return snapshot().items.map(({ challenge }) => ({
    ...challenge,
    player: { id: TENZ_PLAYER_ID, displayName: "TenZ" },
    editorialOrigin: "curated",
    provenance: "ai",
    publishedAt: null,
  }));
}
function fixtureId(index: number) {
  return `40000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
}
function playlist(index = 0): PlaylistPreview {
  return {
    id: fixtureId(index),
    publicationVersion,
    title: `Collection ${index}`,
    description: "Two perspectives",
    credit: {
      kind: index === 0 ? "editorial" : "creator",
      displayName: "Public credit",
    },
    players: [
      { id: TENZ_PLAYER_ID, displayName: "TenZ" },
      {
        id: "20000000-0000-4000-8000-000000000002",
        displayName: "Another player",
      },
    ],
    itemCount: 2,
    publishedAt: "2026-11-21T00:00:00Z",
  };
}
function summary(
  target: SessionSummary["target"] = { kind: "demo" },
): SessionSummary {
  return {
    id: "30000000-0000-4000-8000-000000000003",
    target,
    title: "Saved practice",
    status: "in_progress",
    answeredCount: target.kind === "scenario" ? 0 : 1,
    totalCount: target.kind === "scenario" ? 1 : 3,
    createdAt: "2026-11-21T00:00:00Z",
    updatedAt: "2026-11-21T00:01:00Z",
    completedAt: null,
    endedAt: null,
    ...(target.kind === "playlist"
      ? {
          playlist: {
            publicationVersion,
            credit: playlist().credit,
            players: playlist().players,
          },
        }
      : {}),
  };
}
beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://supabase.example.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");
  account = viewer;
  reads.length = 0;
  const scenarios = previews();
  responses = {
    list_library_previews: { scenarios, nextCursor: null },
    get_library_preview: scenarios.find((item) => item.id === preferredId),
    list_library_players: {
      players: [{ player: scenarios[0].player, scenarioCount: 3, scenarios }],
      nextCursor: null,
    },
    list_library_playlists: { playlists: [playlist()], nextCursor: null },
    get_active_training_session: null,
  };
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Home bounded read composition", () => {
  it("keeps the same public catalogue with and without saved practice", async () => {
    responses.get_active_training_session = summary();
    const guest = await getHomePageData(null);
    expect(guest.resume).toEqual({ status: "guest" });
    expect(guest).not.toHaveProperty("recommendTutorial");
    expect(await getHomePageData(viewer)).toEqual({
      ...guest,
      resume: { status: "ready", data: summary() },
    });
  });

  it("uses the current preferred feature and two distinct seeded moments with real counts", async () => {
    const result = await getHomePageData(null);
    expect(result.featured).toMatchObject({
      status: "ready",
      data: { id: preferredId, publishedAt: null },
    });
    expect(result.moments).toMatchObject({
      status: "ready",
      data: previews()
        .filter((p) => p.id !== preferredId)
        .map((p) => ({ id: p.id })),
    });
    expect(result.players).toEqual({
      status: "ready",
      data: [{ player: previews()[0].player, scenarioCount: 3 }],
    });
    expect(result.playlists).toEqual({ status: "ready", data: [playlist()] });
    expect(result.resume).toEqual({ status: "guest" });
    expect(reads.toSorted()).toEqual(publicReads);
  });

  it("loads saved practice and discovery in parallel without History or per-card reads", async () => {
    const catalogue = Promise.withResolvers<unknown>();
    responses.list_library_previews = catalogue.promise;
    responses.get_active_training_session = summary();
    const pending = getHomePageData(viewer);
    await vi.waitFor(() => expect(reads.toSorted()).toEqual(verifiedReads));
    catalogue.resolve({ scenarios: previews(), nextCursor: "more-scenarios" });
    expect((await pending).resume).toEqual({
      status: "ready",
      data: summary(),
    });
    expect(reads.toSorted()).toEqual(verifiedReads);
  });

  it("retains ordered limits and a preferred feature outside the first catalogue page", async () => {
    const scenarios = Array.from({ length: 20 }, (_, index) => ({
      ...previews()[0],
      id: `scenario-${index}`,
    }));
    responses.list_library_previews = {
      scenarios,
      nextCursor: "next-scenarios",
    };
    const groups = Array.from({ length: 12 }, (_, index) => {
      const player = { id: fixtureId(index), displayName: `Player ${index}` };
      return {
        player,
        scenarioCount: 37 + index,
        scenarios: [{ ...scenarios[index], player }],
      };
    });
    responses.list_library_players = {
      players: groups,
      nextCursor: "next-players",
    };
    responses.list_library_playlists = {
      playlists: Array.from({ length: 20 }, (_, index) => playlist(index)),
      nextCursor: "next-playlists",
    };
    const result = await getHomePageData(null);
    expect(result.featured).toMatchObject({ data: { id: preferredId } });
    expect(result.moments).toMatchObject({
      data: [{ id: "scenario-0" }, { id: "scenario-1" }, { id: "scenario-2" }],
    });
    expect(result.players).toEqual({
      status: "ready",
      data: groups
        .slice(0, 4)
        .map(({ player, scenarioCount }) => ({ player, scenarioCount })),
    });
    expect(result.playlists).toEqual({
      status: "ready",
      data: [playlist(0), playlist(1), playlist(2)],
    });
    expect(reads.toSorted()).toEqual(publicReads);
  });

  it.each(["missing", "failed"])(
    "falls back to the ordered catalogue when preferred is %s",
    async (state) => {
      responses.get_library_preview =
        state === "missing" ? null : new Error("private diagnostic");
      const result = await getHomePageData(null);
      expect(result.featured).toMatchObject({
        status: "ready",
        data: { id: previews()[0].id },
      });
      expect(result.moments).toMatchObject({
        data: previews()
          .slice(1)
          .map(({ id }) => ({ id })),
      });
      expect(JSON.stringify(result)).not.toContain("private diagnostic");
    },
  );

  it.each([
    ["missing", "empty", "ready"],
    ["failed", "empty", "unavailable"],
    ["missing", "failed", "unavailable"],
    ["failed", "failed", "unavailable"],
  ])(
    "distinguishes preferred %s / catalogue %s as %s",
    async (preferred, catalogue, status) => {
      responses.get_library_preview =
        preferred === "missing" ? null : new Error("hidden");
      if (catalogue === "empty")
        responses.list_library_previews = { scenarios: [], nextCursor: null };
      else responses.list_library_previews = new Error("hidden provider error");
      const result = await getHomePageData(null);
      expect(result.featured).toEqual(
        status === "ready" ? { status, data: null } : { status },
      );
      expect(result.players.status).toBe("ready");
      expect(result.playlists.status).toBe("ready");
    },
  );

  it("keeps a healthy feature when its independent catalogue feed fails", async () => {
    responses.list_library_previews = new Error("private diagnostic");
    const result = await getHomePageData(null);
    expect(result.featured).toMatchObject({
      status: "ready",
      data: { id: preferredId },
    });
    expect(result.moments).toEqual({ status: "unavailable" });
    expect(result.players.status).toBe("ready");
  });

  it.each([0, 1, 3])(
    "does not invent moments when %i catalogue entries remain",
    async (size) => {
      const scenarios = Array.from({ length: size }, (_, index) => ({
        ...previews()[0],
        id: `scenario-${index}`,
      }));
      responses.list_library_previews = { scenarios, nextCursor: null };
      const result = await getHomePageData(null);
      expect(result.moments).toMatchObject({
        status: "ready",
        data: scenarios.map(({ id }) => ({ id })),
      });
    },
  );

  it("settles public section and private read failures separately without exposing diagnostics", async () => {
    responses.list_library_players = new Error("private-profile");
    responses.list_library_playlists = new Error("private-playlist");
    responses.get_active_training_session = new Error("private-session");
    const result = await getHomePageData(viewer);
    expect(result.players).toEqual({ status: "unavailable" });
    expect(result.playlists).toEqual({ status: "unavailable" });
    expect(result.resume).toEqual({ status: "unavailable" });
    expect(result.featured.status).toBe("ready");
    expect(result.moments.status).toBe("ready");
    expect(JSON.stringify(result)).not.toMatch(
      /private-profile|private-playlist|private-session/,
    );
  });

  it("represents healthy empty sections separately from failures", async () => {
    responses.list_library_players = { players: [], nextCursor: null };
    responses.list_library_playlists = {
      playlists: [],
      nextCursor: null,
    };
    const result = await getHomePageData(viewer);
    expect(result.players).toEqual({ status: "ready", data: [] });
    expect(result.playlists).toEqual({ status: "ready", data: [] });
    expect(result.resume).toEqual({ status: "ready", data: null });
  });

  it.each(["learner", "creator"] as const)(
    "never reads private progress for an unverified %s",
    async (role) => {
      const result = await getHomePageData({
        ...viewer,
        role,
        emailVerified: false,
      });
      expect(result.resume).toEqual({ status: "unverified" });
      expect(reads.toSorted()).toEqual(publicReads);
      expect(result.featured.status).toBe("ready");
    },
  );

  it.each([
    { kind: "demo" } as const,
    { kind: "scenario", scenarioId: preferredId } as const,
    { kind: "playlist", playlistId } as const,
  ])(
    "returns the existing verified summary for a $kind session without detail reads",
    async (target) => {
      const active = summary(target);
      responses.get_active_training_session = active;
      expect((await getHomePageData(viewer)).resume).toEqual({
        status: "ready",
        data: active,
      });
      expect(reads.toSorted()).toEqual(verifiedReads);
    },
  );

  it("keeps each request's summary separate rather than caching the preceding account", async () => {
    const first = summary(),
      second = {
        ...summary(),
        id: fixtureId(5),
        title: "Another private title",
      };
    responses.get_active_training_session = first;
    expect((await getHomePageData(viewer)).resume).toEqual({
      status: "ready",
      data: first,
    });
    account = { ...viewer, id: fixtureId(6) };
    responses.get_active_training_session = second;
    expect((await getHomePageData(account)).resume).toEqual({
      status: "ready",
      data: second,
    });
    expect((await getHomePageData(null)).resume).toEqual({ status: "guest" });
  });
});
