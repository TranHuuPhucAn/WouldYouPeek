import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";
import type { CreatorListResponse } from "@/contracts/creator";
import type { CreatorPlaylistListResponse, CreatorPlaylistSnapshot, PlaylistDetail } from "@/contracts/playlist";
import { independentClient, rpc } from "./helpers/creator-scenarios";
import { republishScenario, savePlaylist } from "./helpers/playlists";
import type { TestUser } from "./helpers/test-users";

function prepare(action: "apply" | "reset") {
  return execFileSync(process.execPath, [
    "--import", "tsx", "scripts/ticket-review/prepare.ts", action, "creator-catalogue",
  ], { encoding: "utf8" });
}

async function checkCatalogue() {
  const { actors, scenarios: guide, playlists } = JSON.parse(prepare("apply"));
  const login = async (actor: TestUser) => ({ ...actor, client: await independentClient(actor) });
  const owner = await login(actors.creator);
  const other = await login(actors.other);
  const empty = await login(actors.empty);
  const list = (user: TestUser, p_query = "", p_status = "all", p_cursor: string | null = null) =>
    rpc<CreatorListResponse>(user.client, "list_creator_scenarios", { p_query, p_status, p_cursor });
  const first = await list(owner);
  expect(first.scenarios).toHaveLength(20);
  expect(first.scenarios.some(row => row.id === guide.later.id)).toBe(false);
  expect((await list(owner, "Lantern")).scenarios).toMatchObject([guide.later]);
  expect((await list(other, "Lantern")).scenarios).toMatchObject([guide.other]);
  expect(guide.other.id).not.toBe(guide.later.id);
  expect((await list(empty)).scenarios).toEqual([]);
  expect((await list(owner, guide.noMatch)).scenarios).toEqual([]);

  expect(guide.counts).toEqual({ all: 25, unpublished: 21, published: 3, withdrawn: 1 });
  for (const [status, count] of Object.entries(guide.counts)) {
    const page = await list(owner, guide.query, status);
    const rows = [...page.scenarios];
    if (page.nextCursor) {
      const more = () => list(owner, guide.query, status, page.nextCursor);
      const last = await more();
      expect(await more()).toEqual(last);
      expect(last.nextCursor).toBeNull();
      expect(last.scenarios.at(-1)).toMatchObject(guide.later);
      expect((await other.client.rpc("list_creator_scenarios", {
        p_query: guide.query, p_status: status, p_cursor: page.nextCursor,
      })).error?.message).toBe("INVALID_REQUEST");
      rows.push(...last.scenarios);
    }
    expect(rows).toHaveLength(Number(count));
    expect(new Set(rows.map(row => row.id)).size).toBe(count);
    if (status === "all") {
      for (const [example, canReview, reviewed] of [
        [guide.incomplete, false, false], [guide.ready, true, false],
        [guide.reviewed, true, true], [guide.live, true, true],
        [guide.incompleteRevision, false, false], [guide.readyRevision, true, false],
        [guide.withdrawn, true, false],
      ]) {
        expect(rows.find(row => row.id === example.id)).toMatchObject({ canReview, reviewed });
      }
    }
  }
  const search = (user: TestUser, p_query = "", p_status = "all", p_cursor: string | null = null) =>
    rpc<CreatorPlaylistListResponse>(user.client, "list_creator_playlists", { p_query, p_status, p_cursor });
  const initial = await search(owner);
  expect(initial.playlists).toHaveLength(20);
  expect(initial.playlists.some(row => row.id === playlists.later.id)).toBe(false);
  expect((await search(owner, "Beacon", "unpublished")).playlists).toMatchObject([playlists.later]);
  expect((await search(owner, "Beacon", "published")).playlists).toEqual([]);
  expect((await search(other, "Beacon")).playlists).toMatchObject([playlists.other]);
  expect(playlists.other.id).not.toBe(playlists.later.id);
  expect((await search(empty)).playlists).toEqual([]);
  expect((await search(owner, playlists.noMatch)).playlists).toEqual([]);
  expect(playlists.counts).toEqual({ all: 24, unpublished: 21, published: 2, withdrawn: 1 });
  for (const [status, count] of Object.entries(playlists.counts)) {
    const page = await search(owner, playlists.query, status);
    const rows = [...page.playlists];
    if (page.nextCursor) {
      const last = await search(owner, playlists.query, status, page.nextCursor);
      expect(last.nextCursor).toBeNull();
      expect(last.playlists.at(-1)).toMatchObject({ ...playlists.later, canReview: true });
      rows.push(...last.playlists);
    }
    expect(rows).toHaveLength(Number(count));
    expect(new Set(rows.map(row => row.id)).size).toBe(count);
    if (status === "published") {
      expect(rows.find(row => row.id === playlists.incomplete.id)).toMatchObject({
        ...playlists.incomplete, canReview: false,
        publication: { availability: "available", hasUnpublishedChanges: true },
      });
      expect(rows.find(row => row.id === playlists.blocked.id)).toMatchObject({
        ...playlists.blocked, canReview: false, publication: { availability: "blocked" },
      });
    }
    if (status === "withdrawn") expect(rows).toMatchObject([playlists.withdrawn]);
  }
  const detail = await rpc<PlaylistDetail>(owner.client, "get_library_playlist", {
    p_playlist_id: playlists.incomplete.id,
  });
  expect(detail).toMatchObject(playlists.live);
  expect(detail.items).toHaveLength(1);
  expect(detail.items[0].scenarioId).toBe(guide.live.id);
  return { owner, guide, playlists };
}

it("restores owner-scoped Studio searches after editing a Playlist and publishing a Scenario", async () => {
  const { owner, guide, playlists } = await checkCatalogue();
  const playlist = await rpc<CreatorPlaylistSnapshot>(owner.client, "get_creator_playlist", {
    p_playlist_id: playlists.later.id,
  });
  await savePlaylist(owner, playlist, { ...playlist.draft.content, title: "Changed" });
  const draft = await rpc<import("@/contracts/creator").CreatorScenarioSnapshot>(
    owner.client, "get_creator_scenario", { p_scenario_id: guide.later.id });
  await republishScenario(owner, draft);
  const fresh = await checkCatalogue();
  expect(fresh.guide.later.id).not.toBe(guide.later.id);
  expect(fresh.playlists.later.id).not.toBe(playlists.later.id);
  prepare("reset");
}, 60000);
