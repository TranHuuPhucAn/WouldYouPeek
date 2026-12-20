import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import type { CreatorPlaylistScenarioList, CreatorPlaylistSnapshot } from "@/contracts/playlist";
import type { playlistEditor } from "../../scripts/ticket-review/playlist-editor";
import { independentClient, rpc } from "./helpers/creator-scenarios";
import { savePlaylist } from "./helpers/playlists";
import type { TestUser } from "./helpers/test-users";

async function apply() {
  const { actors, editor }: {
    actors: { creator: TestUser };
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
  return { editor, creator: { ...actors.creator, client }, draft, read };
}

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
