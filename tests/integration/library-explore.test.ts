import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import type { PlayerListResponse } from "@/contracts/player";
import type { LibraryListResponse } from "@/contracts/library";
import type { LibraryPlaylistResponse } from "@/contracts/playlist";
import type {
  SessionMutationResponse,
  SessionSnapshot,
} from "@/contracts/session";
import {
  createVerifiedCreator,
  independentClient,
  publishScenarioFixture,
  rpc,
  startSingle,
  validContent,
} from "./helpers/creator-scenarios";
import {
  publishPlaylist,
  saveProfile,
  selected,
  startPlaylist,
} from "./helpers/playlists";
import { createLocalTestClient } from "./helpers/local-supabase";
import { cleanupTestUsers, createVerifiedTestUser } from "./helpers/test-users";

it("keeps only Untouched items in the owner's Explore across visits", async () => {
  const owner = await createVerifiedCreator();
  const learner = await createVerifiedTestUser();
  try {
    await saveProfile(owner, "Explore coach");
    const content = validContent();
    const name = "Explore " + randomUUID().slice(0, 8);
    content.source.player = name;
    const selections = [];
    for (let n = 0; n < 5; n++)
      selections.push(selected(await publishScenarioFixture(owner, content)));
    const ids = selections.map((s) => s.scenarioId);
    const playlist = await publishPlaylist(owner, selections);
    async function check(
      client: typeof owner.client,
      remaining: string[],
      playlistVisible: boolean,
    ) {
      const filter = { p_query: name, p_untouched: true };
      const { players } = await rpc<PlayerListResponse>(
        client,
        "list_library_players",
        filter,
      );
      expect(players).toHaveLength(1);
      expect(players[0].scenarioCount).toBe(remaining.length);
      expect(players[0].scenarios.every((s) => remaining.includes(s.id))).toBe(
        true,
      );
      const listed = [];
      let cursor: string | null = null;
      do {
        const page: LibraryListResponse = await rpc(
          client,
          "list_library_previews",
          {
            p_untouched: true,
            p_player_id: players[0].player.id,
            p_limit: 2,
            p_cursor: cursor,
          },
        );
        if (page.nextCursor) {
          const switched = await client.rpc("list_library_previews", {
            p_player_id: players[0].player.id,
            p_cursor: page.nextCursor,
          });
          expect(switched.error?.message).toBe("INVALID_REQUEST");
        }
        listed.push(...page.scenarios.map((s) => s.id));
        cursor = page.nextCursor;
      } while (cursor);
      expect(listed.sort()).toEqual([...remaining].sort());
      const { playlists } = await rpc<LibraryPlaylistResponse>(
        client,
        "list_library_playlists",
        filter,
      );
      expect(playlists.map((p) => p.id)).toEqual(
        playlistVisible ? [playlist.id] : [],
      );
    }
    const end = (run: SessionSnapshot) =>
      rpc(learner.client, "end_training_session", {
        p_session_id: run.id,
        p_expected_revision: run.revision,
        p_request_id: randomUUID(),
      });
    await rpc(learner.client, "get_library_preview", { p_scenario_id: ids[0] });
    await rpc(learner.client, "get_library_playlist", {
      p_playlist_id: playlist.id,
    });
    await check(learner.client, ids, true);
    let run = (await startPlaylist(learner, playlist)).session;
    await check(learner.client, ids.slice(1), false);
    for (let index = 0; index < 2; index++) {
      const item = run.items[index];
      run = (
        await rpc<SessionMutationResponse>(
          learner.client,
          "submit_session_answer",
          {
            p_session_id: run.id,
            p_item_id: item.id,
            p_option_id: item.challenge.options[0].id,
            p_expected_revision: run.revision,
            p_request_id: randomUUID(),
          },
        )
      ).session;
      await check(learner.client, ids.slice(index + 1), false);
      run = (
        await rpc<SessionMutationResponse>(
          learner.client,
          "advance_training_session",
          {
            p_session_id: run.id,
            p_from_item_id: item.id,
            p_expected_revision: run.revision,
            p_request_id: randomUUID(),
          },
        )
      ).session;
    }
    await check(learner.client, ids.slice(3), false);
    await end(run);
    await check(await independentClient(learner), ids.slice(3), false);
    const single = await startSingle(learner, ids[4]);
    await end(single);
    await check(await independentClient(learner), [ids[3]], false);
    await check(owner.client, ids, true);
    await check(createLocalTestClient(), ids, true);
  } finally {
    await cleanupTestUsers([learner]);
  }
});
