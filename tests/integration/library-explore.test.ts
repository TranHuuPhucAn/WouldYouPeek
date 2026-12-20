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
  finishSession,
  independentClient,
  publishScenarioFixture,
  rpc,
  saveDraftFixture,
  startSingle,
  validContent,
} from "./helpers/creator-scenarios";
import {
  publishPlaylist,
  republishScenario,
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

it("filters complete player rows by the viewer's latest eligible attempt", async () => {
  const owner = await createVerifiedCreator();
  const learner = await createVerifiedTestUser();
  try {
    const content = validContent();
    const name = "Progress " + randomUUID().slice(0, 8);
    content.source.player = name;
    const ids: string[] = [];
    for (let i = 0; i < 9; i++)
      ids.push((await publishScenarioFixture(owner, content)).id);
    const rows = (p_progress: string, client = learner.client) =>
      rpc<PlayerListResponse>(client, "list_library_players", {
        p_query: name,
        p_rows: true,
        p_progress,
      }).then((page) => page.players);
    await rpc(learner.client, "get_library_preview", { p_scenario_id: ids[0] });
    expect((await rows("unplayed"))[0].scenarioCount).toBe(9);
    const abandoned = await startSingle(learner, ids[1]);
    await rpc(learner.client, "end_training_session", {
      p_session_id: abandoned.id,
      p_expected_revision: abandoned.revision,
      p_request_id: randomUUID(),
    });
    const active = await startSingle(learner, ids[0]);
    expect(await rows("in-progress")).toMatchObject([
      {
        scenarioCount: 1,
        scenarios: [{ id: ids[0], progress: "in-progress" }],
      },
    ]);
    expect(await rows("completed")).toEqual([]);
    const [group] = await rows("unplayed");
    expect(group.scenarioCount).toBe(7);
    expect(group.scenarios.map((s) => s.id)).toEqual(ids.slice(3).reverse());
    const continuation = {
      p_player_id: group.player.id,
      p_cursor: group.nextCursor,
      p_progress: "unplayed",
      p_query: name,
    };
    const rest = await rpc<LibraryListResponse>(
      learner.client,
      "list_library_previews",
      continuation,
    );
    expect(rest.scenarios.map((s) => s.id)).toEqual([ids[2]]);
    expect(rest.nextCursor).toBeNull();
    for (const [client, changes] of [
      [learner.client, { p_query: "other" }],
      [learner.client, { p_player_id: null }],
      [learner.client, { p_progress: "all" }],
      [owner.client, {}],
    ] as const) {
      const { error } = await client.rpc("list_library_previews", {
        ...continuation,
        ...changes,
      });
      expect(error?.message).toBe("INVALID_REQUEST");
    }
    await finishSession(learner, active);
    expect(await rows("completed")).toMatchObject([
      {
        scenarioCount: 1,
        scenarios: [{ id: ids[0], progress: "completed" }],
      },
    ]);
    expect((await rows("all"))[0].scenarioCount).toBe(9);
    expect(await rows("completed", owner.client)).toEqual([]);
    expect((await rows("unplayed", owner.client))[0].scenarioCount).toBe(9);
    expect(
      (
        await createLocalTestClient().rpc("list_library_players", {
          p_progress: "completed",
        })
      ).error?.message,
    ).toBe("AUTH_REQUIRED");
  } finally {
    await cleanupTestUsers([learner]);
  }
});

it("keeps a Playlist in progress through final review while its saved decision is Completed", async () => {
  const owner = await createVerifiedCreator();
  const learner = await createVerifiedTestUser();
  try {
    await saveProfile(owner, "Progress coach");
    const content = validContent();
    const name = "Progress " + randomUUID().slice(0, 8);
    content.source.player = name;
    const entry = selected(await publishScenarioFixture(owner, content));
    const playlist = await publishPlaylist(owner, [entry]);
    const second = await publishPlaylist(owner, [entry]);
    const list = (p_progress: string, client = learner.client) =>
      rpc<LibraryPlaylistResponse>(client, "list_library_playlists", {
        p_query: name,
        p_progress,
      }).then((page) => page.playlists);
    const first = await rpc<LibraryPlaylistResponse>(
      learner.client,
      "list_library_playlists",
      { p_query: name, p_progress: "unplayed", p_limit: 1 },
    );
    expect(first.playlists.map((p) => p.id)).toEqual([second.id]);
    const next = {
      p_query: name,
      p_progress: "unplayed",
      p_cursor: first.nextCursor,
    };
    expect(
      (
        await rpc<LibraryPlaylistResponse>(
          learner.client,
          "list_library_playlists",
          next,
        )
      ).playlists.map((p) => p.id),
    ).toEqual([playlist.id]);
    for (const change of [
      { p_query: "other" },
      { p_progress: "completed" },
      { p_player_id: randomUUID() },
    ])
      expect(
        (
          await learner.client.rpc("list_library_playlists", {
            ...next,
            ...change,
          })
        ).error?.message,
      ).toBe("INVALID_REQUEST");
    const run = (await startPlaylist(learner, playlist)).session;
    const item = run.items[0];
    const review = (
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
    expect(await list("in-progress")).toMatchObject([
      { id: playlist.id, progress: "in-progress" },
    ]);
    expect(await list("completed")).toHaveLength(0);
    expect(await list("in-progress", owner.client)).toHaveLength(0);
    expect(
      await rpc<PlayerListResponse>(learner.client, "list_library_players", {
        p_query: name,
        p_progress: "completed",
      }),
    ).toMatchObject({
      players: [
        { scenarios: [{ id: entry.scenarioId, progress: "completed" }] },
      ],
    });
    await finishSession(learner, review);
    expect(await list("completed")).toMatchObject([
      { id: playlist.id, progress: "completed" },
    ]);
    expect((await list("all")).map((p) => p.progress)).toEqual([
      undefined,
      "completed",
    ]);
    const replay = (await startPlaylist(learner, playlist)).session;
    expect(await list("completed")).toHaveLength(0);
    expect(await list("in-progress")).toMatchObject([{ id: playlist.id }]);
    await rpc(learner.client, "end_training_session", {
      p_session_id: replay.id,
      p_expected_revision: replay.revision,
      p_request_id: randomUUID(),
    });
    expect(await list("completed")).toMatchObject([{ id: playlist.id }]);
  } finally {
    await cleanupTestUsers([learner]);
  }
});

it("counts a pinned mixed Playlist once per player even after a player leaves the standalone catalogue", async () => {
  const creator = await createVerifiedCreator();
  await saveProfile(creator);
  const content = validContent();
  const name = "Pinned " + randomUUID();
  content.source.player = name;
  const original = await publishScenarioFixture(creator, content);
  const guest = createLocalTestClient();
  const {
    players: [{ player }],
  } = await rpc<PlayerListResponse>(guest, "list_library_players", {
    p_query: name,
  });
  content.source.player = "Another " + randomUUID();
  const another = await publishScenarioFixture(creator, content);
  const selections = [selected(original), selected(another)];
  const first = await publishPlaylist(creator, selections);
  const second = await publishPlaylist(creator, selections);
  const counts = (client = guest, progress?: string, id = player.id) =>
    rpc(client, "get_library_player_counts", {
      p_player_id: id,
      p_progress: progress,
    });
  expect(await counts()).toEqual({ scenarioCount: 1, playlistCount: 2 });
  expect(await counts(guest, undefined, randomUUID())).toBeNull();
  await republishScenario(
    creator,
    await saveDraftFixture(creator, original, content),
  );
  expect(await counts()).toEqual({ scenarioCount: 0, playlistCount: 2 });
  const page = await rpc<LibraryPlaylistResponse>(
    guest,
    "list_library_playlists",
    { p_player_id: player.id, p_limit: 1 },
  );
  expect(page.playlists).toMatchObject([
    {
      id: second.id,
      players: [player, { displayName: content.source.player }],
    },
  ]);
  expect(page.nextCursor).toBeTruthy();
  const learner = await createVerifiedTestUser();
  try {
    await startPlaylist(learner, first);
    expect(await counts(learner.client, "in-progress")).toEqual({
      scenarioCount: 0,
      playlistCount: 1,
    });
    expect(await counts(learner.client, "unplayed")).toEqual({
      scenarioCount: 0,
      playlistCount: 1,
    });
    expect(await counts(creator.client, "in-progress")).toEqual({
      scenarioCount: 0,
      playlistCount: 0,
    });
    expect(await counts(creator.client, "unplayed")).toEqual({
      scenarioCount: 0,
      playlistCount: 2,
    });
    expect(
      (
        await guest.rpc("get_library_player_counts", {
          p_player_id: player.id,
          p_progress: "completed",
        })
      ).error?.message,
    ).toBe("AUTH_REQUIRED");
  } finally {
    await cleanupTestUsers([learner]);
  }
});
