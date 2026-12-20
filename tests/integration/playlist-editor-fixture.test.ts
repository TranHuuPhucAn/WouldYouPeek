import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import type { CreatorPlaylistScenarioList, CreatorPlaylistSnapshot } from "@/contracts/playlist";
import type { playlistEditor } from "../../scripts/ticket-review/playlist-editor";
import { createVerifiedCreator, independentClient, rpc, saveDraftFixture } from "./helpers/creator-scenarios";
import { savePlaylist, publishReviewed, reviewPlaylist, startArgs, startPlaylist, withdrawScenario, republishScenario } from "./helpers/playlists";
import type { CreatorScenarioSnapshot } from "@/contracts/creator";
import type { SessionSnapshot } from "@/contracts/session";
import { answer } from "../../scripts/ticket-review/player";
import { createVerifiedTestUser } from "./helpers/test-users";
import { createLocalTestClient } from "./helpers/local-supabase";
import { objectPath } from "./helpers/videos";
import type { TestUser } from "./helpers/test-users";

async function apply() {
  const { actors, editor }: {
    actors: Record<"creator" | "publisher" | "returning" | "visitor", TestUser>;
    editor: Awaited<ReturnType<typeof playlistEditor>>;
  } = JSON.parse(execFileSync(process.execPath, [
    "--import", "tsx", "scripts/ticket-review/prepare.ts", "apply", "playlist-editor",
  ], { encoding: "utf8" }));
  const client = await independentClient(actors.creator);
  const read = () => rpc<CreatorPlaylistSnapshot>(client, "get_creator_playlist", {
    p_playlist_id: editor.id,
  });
  const draft = await read();
  expect(draft.publication.state).toBe("never_published");
  expect(draft.revision).toBe(editor.revision);
  expect(editor.selected).toHaveLength(19);
  expect(editor.additions).toHaveLength(2);
  expect(draft.draft.content.items).toEqual(editor.selected.map(item => item.selection));
  const picker = (args = {}) => rpc<CreatorPlaylistScenarioList>(
    client, "list_creator_playlist_scenarios", args,
  );
  const first = await picker();
  expect(first.scenarios).toHaveLength(20);
  expect(first.nextCursor).toBeTruthy();
  const last = await picker({ p_cursor: first.nextCursor });
  expect(last.nextCursor).toBeNull();
  const all = [...first.scenarios, ...last.scenarios];
  expect(new Set(all.map(item => item.scenarioId)).size).toBe(21);
  expect(new Set(all.map(item => item.player.displayName)).size).toBe(21);
  const expected = [...editor.selected, ...editor.additions].map(item => ({
    ...item.selection, title: item.title, player: { displayName: item.player },
  }));
  expect(all).toMatchObject([expected[20], ...expected.slice(0, 19).reverse(), expected[19]]);
  for (const p_query of ["Crossfire 20", "Scout20"])
    expect((await picker({ p_query })).scenarios).toMatchObject([expected[19]]);
  return { actors, editor, creator: { ...actors.creator, client }, draft, read };
}

it("requires fresh publication after restoration and retains an independent player's recording and choice across reset", async () => {
  const { actors, editor: { versions } } = await apply();
  const owner = { ...actors.publisher, client: await independentClient(actors.publisher) };
  const visitor = { ...actors.visitor, client: await independentClient(actors.visitor) };
  const saved = await rpc<SessionSnapshot>(await independentClient(actors.returning), "get_training_session", {
    p_session_id: versions.saved.session,
  });
  expect(saved.currentIndex).toBe(1);
  expect(saved.items.filter(item => item.answer)).toHaveLength(1);
  expect(saved.items.map(({ challenge }) => [challenge.id, challenge.contentVersion]))
    .toEqual(versions.saved.items.map(item => [item.scenarioId, item.scenarioVersion]));
  expect(saved.playlist?.credit.displayName).toBe("Anchor Coach");
  const read = () => rpc<CreatorPlaylistSnapshot>(owner.client, "get_creator_playlist", {
    p_playlist_id: versions.id,
  });
  const draft = await read();
  expect(await rpc(visitor.client, "get_library_playlist", { p_playlist_id: versions.id })).toMatchObject({
    publicationVersion: versions.current.version,
    credit: { displayName: "Flank Coach" },
    items: versions.current.items,
  });
  expect(draft.draft.content.items).toEqual(versions.draft.items);
  expect(draft.items[2].currentVersion).toBe(versions.latest.scenarioVersion);
  expect(draft.draft.content.items[2].scenarioVersion).not.toBe(versions.latest.scenarioVersion);
  const source = await rpc<CreatorScenarioSnapshot>(owner.client, "get_creator_scenario", {
    p_scenario_id: versions.withdraw,
  });
  await republishScenario(owner, await withdrawScenario(owner, source));
  const blocked = await read();
  const failed = await visitor.client.rpc("start_playlist_training_session", startArgs(blocked));
  expect(failed.error?.message).toBe("PLAYLIST_UNAVAILABLE");
  expect(await rpc(visitor.client, "list_training_sessions")).toMatchObject({ sessions: [] });
  const live = await publishReviewed(owner, await reviewPlaylist(owner, blocked));
  expect((await startPlaylist(visitor, live)).created).toBe(true);
  const independent = await createVerifiedTestUser();
  const session = await answer(independent, (await startPlaylist(independent, live)).session);
  expect(session.playlist?.credit.displayName).toBe("Rotation Coach");
  const recording = () => rpc<{ assetId: string }>(independent.client, "authorize_video_playback", {
    p_context: { kind: "session-item", sessionId: session.id, itemId: session.items[0].id, phase: "reveal" },
  });
  const before = await recording();
  expect(before.assetId).toBeTruthy();
  const bytes = async () => {
    const { data, error } = await createLocalTestClient("admin").storage.from("creator-vods")
      .download(objectPath(owner, before.assetId));
    if (error) throw error;
    return Buffer.from(await data.arrayBuffer());
  };
  const original = await bytes();
  execFileSync(process.execPath, ["--import", "tsx", "scripts/ticket-review/prepare.ts", "reset", "playlist-editor"]);
  expect(await rpc(independent.client, "get_training_session", { p_session_id: session.id })).toEqual(session);
  expect((await recording()).assetId).toBe(before.assetId);
  expect((await bytes()).equals(original)).toBe(true);
}, 60_000);

it("protects device two's saved title and selected version from stale edits", async () => {
  const { creator, editor } = await apply();
  const { incomplete, scenario, sequence, newer } = editor.conflicts;
  const second = { ...creator, client: await independentClient(creator) };
  const playlist = (user: TestUser, id: string) =>
    rpc<CreatorPlaylistSnapshot>(user.client, "get_creator_playlist", { p_playlist_id: id });
  const readScenario = (user: TestUser) =>
    rpc<CreatorScenarioSnapshot>(user.client, "get_creator_scenario", { p_scenario_id: scenario.id });
  const unfinished = await playlist(second, incomplete.id);
  expect(unfinished).toEqual(await playlist(creator, incomplete.id));
  expect(unfinished.revision).toBe(incomplete.revision);
  expect(unfinished.draft.content.title).toBe("");
  expect(unfinished.draft.content.items).toEqual([editor.selected[1].selection, editor.selected[0].selection]);
  expect(unfinished.readiness.canReview).toBe(false);

  const local = await readScenario(creator);
  expect(local.revision).toBe(scenario.revision);
  const saved = await saveDraftFixture(second, await readScenario(second), {
    ...local.draft.content, title: "South",
  });
  const stale = await creator.client.rpc("save_creator_scenario", {
    p_scenario_id: scenario.id, p_request_id: randomUUID(),
    p_expected_revision: local.revision, p_content: { ...local.draft.content, title: "North" },
  });
  expect(stale.error?.message).toBe("SCENARIO_CONFLICT");
  expect(saved.revision).toBe(local.revision + 1);
  expect(saved.draft.content.title).toBe("South");
  expect(await readScenario(creator)).toEqual(saved);

  const ordered = await playlist(creator, sequence.id);
  expect(ordered.revision).toBe(sequence.revision);
  const { content } = ordered.draft;
  expect(content.items).toEqual(sequence.items);
  expect(content.items[0].scenarioVersion).not.toBe(newer.scenarioVersion);
  expect(ordered.items[0].currentVersion).toBe(newer.scenarioVersion);
  const items = [newer, content.items[1]];
  const updated = await savePlaylist(second, await playlist(second, sequence.id), { ...content, items });
  const reorder = await creator.client.rpc("save_creator_playlist", {
    p_playlist_id: sequence.id, p_request_id: randomUUID(),
    p_expected_revision: ordered.revision, p_content: { ...content, items: [...content.items].reverse() },
  });
  expect(reorder.error?.message).toBe("PLAYLIST_CONFLICT");
  expect(updated.revision).toBe(ordered.revision + 1);
  expect(updated.draft.content.items).toEqual(items);
  expect(await playlist(creator, sequence.id)).toEqual(updated);

  const fresh = await apply();
  const other = await createVerifiedCreator();
  for (const key of ["incomplete", "sequence", "scenario"] as const) {
    const replacement = fresh.editor.conflicts[key];
    expect(replacement.revision).toBe(editor.conflicts[key].revision);
    expect(replacement.id).not.toBe(editor.conflicts[key].id);
    const denied = key === "scenario"
      ? await other.client.rpc("get_creator_scenario", { p_scenario_id: replacement.id })
      : await other.client.rpc("get_creator_playlist", { p_playlist_id: replacement.id });
    expect(denied.error?.message).toBe(key === "scenario" ? "SCENARIO_NOT_FOUND" : "PLAYLIST_NOT_FOUND");
  }
}, 60_000);

it("rejects duplicate and over-limit saves without a revision change and restores the private order", async () => {
  const { editor, creator, draft, read } = await apply();
  const { content } = draft.draft;
  const twenty = [...content.items, editor.additions[0].selection];
  for (const items of [
    [...content.items, content.items[0]],
    [...twenty, editor.additions[1].selection],
  ]) {
    const result = await creator.client.rpc("save_creator_playlist", {
      p_playlist_id: draft.id,
      p_request_id: randomUUID(),
      p_expected_revision: draft.revision,
      p_content: { ...content, items },
    });
    expect(result.error?.message).toBe("INVALID_REQUEST");
    expect(await read()).toEqual(draft);
  }
  const changed = [...twenty.slice(1), editor.additions[1].selection];
  await savePlaylist(creator, draft, { ...content, items: changed });
  expect((await read()).draft.content.items).toEqual(changed);
  const fresh = await apply();
  expect(fresh.editor.id).not.toBe(editor.id);
  expect(fresh.editor.selected.map(item => item.title)).toEqual(editor.selected.map(item => item.title));
}, 60_000);
