import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type {
  CreatorPlaylistListResponse,
  CreatorPlaylistScenarioList,
  CreatorPlaylistSnapshot,
  LibraryPlaylistResponse,
  PlaylistDetail,
  PlaylistMutationResponse,
} from "@/contracts/playlist";
import type {
  CreatorProfile,
  CreatorProfileMutationResponse,
} from "@/contracts/creator-profile";
import {
  createDraftFixture,
  createVerifiedCreator,
  publishScenarioFixture,
  rpc,
  saveDraftFixture,
  validContent,
} from "./helpers/creator-scenarios";
import { createLocalTestClient } from "./helpers/local-supabase";
import { createVerifiedTestUser } from "./helpers/test-users";
import {
  createPlaylist,
  expectMetadataOnly,
  playlistChecklist,
  publishArgs,
  publishPlaylist,
  publishReviewed,
  republishScenario,
  reviewPlaylist,
  savePlaylist,
  saveProfile,
  selected,
  startArgs,
  startPlaylist,
  withdrawScenario,
} from "./helpers/playlists";

describe("creator playlists through real Auth and Data clients", () => {
  it("restricts new selections to current eligible versions but keeps previously saved versions", async () => {
    const owner = await createVerifiedCreator();
    const learner = await createVerifiedTestUser();
    const picker = "list_creator_playlist_scenarios";
    expect((await learner.client.rpc(picker)).error?.message).toBe(
      "CREATOR_REQUIRED",
    );
    expect((await createLocalTestClient().rpc(picker)).error).toBeTruthy();

    const request = { p_request_id: randomUUID() };
    const create = () =>
      rpc<PlaylistMutationResponse>(
        owner.client,
        "create_creator_playlist",
        request,
      );
    const { playlist: blank } = await create();
    expect(await create()).toMatchObject({
      replayed: true,
      playlist: { id: blank.id },
    });
    expect(blank.draft.content).toEqual({
      title: "",
      description: "",
      items: [],
    });
    expect(blank.publication.state).toBe("never_published");
    expect(blank.readiness.canReview).toBe(false);
    const source = await publishScenarioFixture(owner);
    const pinned = await createPlaylist(owner, [selected(source)]);
    const current = await republishScenario(
      owner,
      await saveDraftFixture(owner, source, {
        ...source.draft.content,
        title: "Updated decision",
      }),
    );
    for (const candidate of [source, current]) {
      if (candidate === current) {
        await withdrawScenario(owner, current);
        expect(
          (await rpc<CreatorPlaylistScenarioList>(owner.client, picker))
            .scenarios,
        ).toEqual([]);
      }
      const result = await owner.client.rpc("save_creator_playlist", {
        p_playlist_id: blank.id,
        p_request_id: randomUUID(),
        p_expected_revision: blank.revision,
        p_content: { ...blank.draft.content, items: [selected(candidate)] },
      });
      expect(result.error?.message).toBe("INVALID_REQUEST");
    }
    const edited = await savePlaylist(owner, pinned, {
      ...pinned.draft.content,
      title: "Retained selection",
    });
    expect(edited.draft.content.items).toEqual([selected(source)]);
    expect(edited.readiness.canReview).toBe(false);
  });

  it("paginates distinct owned draft titles within each publication filter and rejects cross-view cursors", async () => {
    const owner = await createVerifiedCreator();
    const other = await createVerifiedCreator();
    await saveProfile(owner);
    const items = [selected(await publishScenarioFixture(owner))];
    const title = "Retake 100%_";
    const expected: Record<string, CreatorPlaylistSnapshot[]> = {
      all: [],
      unpublished: [],
      published: [],
      withdrawn: [],
    };
    for (const status of ["unpublished", "published", "withdrawn"]) {
      for (let i = 0; i < 2; i++) {
        let draft = await createPlaylist(owner, items, title);
        if (status !== "unpublished") {
          draft = await publishReviewed(
            owner,
            await reviewPlaylist(owner, draft),
          );
          if (status === "withdrawn") {
            draft = (
              await rpc<PlaylistMutationResponse>(
                owner.client,
                "unpublish_creator_playlist",
                {
                  p_playlist_id: draft.id,
                  p_request_id: randomUUID(),
                  p_expected_revision: draft.revision,
                },
              )
            ).playlist;
          }
        }
        expected[status].unshift(draft);
        expected.all.unshift(draft);
      }
    }
    await createPlaylist(other, [], title);
    await createPlaylist(owner, [], "Retake 100abc");
    const query = "  TAKE 100%_ ";
    for (const [status, drafts] of Object.entries(expected)) {
      const args = { p_status: status, p_query: query, p_limit: 1 };
      const first = await rpc<CreatorPlaylistListResponse>(
        owner.client,
        "list_creator_playlists",
        args,
      );
      expect(first.nextCursor).toBeTruthy();
      expect(first.playlists).toHaveLength(1);
      expect(first.playlists[0].savedAt).toBe(drafts[0].draft.savedAt);
      const continuation = {
        ...args,
        p_cursor: first.nextCursor!,
        p_limit: 50,
      };
      const next = await rpc<CreatorPlaylistListResponse>(
        owner.client,
        "list_creator_playlists",
        continuation,
      );
      expect(next.nextCursor).toBeNull();
      expect(
        [...first.playlists, ...next.playlists].map((row) => row.id),
      ).toEqual(drafts.map((draft) => draft.id));
      for (const [actor, change] of [
        [owner, { p_query: "different" }],
        [owner, { p_status: status === "all" ? "published" : "all" }],
        [other, {}],
      ] as const) {
        const { error } = await actor.client.rpc("list_creator_playlists", {
          ...continuation,
          ...change,
        });
        expect(error?.message).toBe("INVALID_REQUEST");
      }
    }
  });

  // Immutable publications deliberately remain until disposal of the owned stack.
  it("requires an explicit public name, isolates owners, and publishes full mixed-player metadata", async () => {
    const owner = await createVerifiedCreator(),
      other = await createVerifiedCreator(),
      learner = await createVerifiedTestUser();
    const guest = createLocalTestClient();
    expect(
      await rpc<CreatorProfile>(owner.client, "get_creator_profile"),
    ).toEqual({ displayName: null, revision: 0 });
    const prefix = `Mixed ${randomUUID()}`;
    const oneContent = validContent();
    oneContent.source.player = `${prefix} Alpha`;
    const twoContent = validContent();
    twoContent.source.player = `${prefix} Beta`;
    const one = await publishScenarioFixture(owner, oneContent),
      two = await publishScenarioFixture(owner, twoContent);
    await createDraftFixture(owner, {
      ...validContent(),
      title: "Private candidate draft",
    });
    const foreign = await publishScenarioFixture(other);
    let playlist = await createPlaylist(owner, [selected(two), selected(one)]);
    expect(playlist.readiness.canReview).toBe(false);
    expect(
      (
        await owner.client.rpc("review_creator_playlist", {
          p_playlist_id: playlist.id,
          p_request_id: randomUUID(),
          p_expected_revision: playlist.revision,
          p_profile_revision: 0,
          p_checklist: playlistChecklist(),
        })
      ).error?.message,
    ).toBe("DRAFT_NOT_READY");
    const profile = await saveProfile(owner, "  Public\u00a0  Coach  ");
    expect(profile.displayName).toBe("Public Coach");
    const candidates = await rpc<CreatorPlaylistScenarioList>(
      owner.client,
      "list_creator_playlist_scenarios",
    );
    expect(
      new Set(candidates.scenarios.map((item) => item.scenarioId)),
    ).toEqual(new Set([one.id, two.id]));
    expectMetadataOnly(candidates, owner);
    const picker = "list_creator_playlist_scenarios";
    const firstPage = await rpc<CreatorPlaylistScenarioList>(
      owner.client,
      picker,
      { p_limit: 1 },
    );
    expect(firstPage.nextCursor).toBeTruthy();
    const continuation = { p_cursor: firstPage.nextCursor! };
    expect((await other.client.rpc(picker, continuation)).error?.message).toBe(
      "INVALID_REQUEST",
    );
    const lastPage = await rpc<CreatorPlaylistScenarioList>(
      owner.client,
      picker,
      continuation,
    );
    expect([...firstPage.scenarios, ...lastPage.scenarios]).toEqual(
      candidates.scenarios,
    );
    const missing = await other.client.rpc("get_creator_playlist", {
      p_playlist_id: randomUUID(),
    });
    const denied = await other.client.rpc("get_creator_playlist", {
      p_playlist_id: playlist.id,
    });
    expect(denied.error?.message).toBe("PLAYLIST_NOT_FOUND");
    expect(denied.error).toEqual(missing.error);
    expect(
      (
        await other.client.rpc("save_creator_playlist", {
          p_playlist_id: playlist.id,
          p_request_id: randomUUID(),
          p_expected_revision: playlist.revision,
          p_content: playlist.draft.content,
        })
      ).error?.message,
    ).toBe("PLAYLIST_NOT_FOUND");
    expect(
      (
        await owner.client.rpc("save_creator_playlist", {
          p_playlist_id: playlist.id,
          p_request_id: randomUUID(),
          p_expected_revision: playlist.revision,
          p_content: { ...playlist.draft.content, items: [selected(foreign)] },
        })
      ).error?.message,
    ).toBe("INVALID_REQUEST");
    playlist = await publishReviewed(
      owner,
      await reviewPlaylist(owner, playlist, profile),
    );
    const detail = await rpc<PlaylistDetail>(guest, "get_library_playlist", {
      p_playlist_id: playlist.id,
    });
    expect(detail.credit).toEqual({
      kind: "creator",
      displayName: "Public Coach",
    });
    expect(detail.items.map((item) => item.scenarioId)).toEqual([
      two.id,
      one.id,
    ]);
    expect(detail.players.map((player) => player.displayName)).toEqual([
      twoContent.source.player,
      oneContent.source.player,
    ]);
    expectMetadataOnly(detail, owner);
    expect(
      await rpc<PlaylistDetail>(learner.client, "get_library_playlist", {
        p_playlist_id: playlist.id,
      }),
    ).toEqual(detail);
    for (const player of detail.players) {
      const page = await rpc<LibraryPlaylistResponse>(
        guest,
        "list_library_playlists",
        { p_player_id: player.id },
      );
      expect(
        page.playlists.filter((row) => row.id === playlist.id),
      ).toHaveLength(1);
      expect(page.playlists[0].itemCount).toBe(2);
    }
    expect(
      (
        await guest.rpc("start_playlist_training_session", {
          p_request_id: randomUUID(),
          p_playlist_id: playlist.id,
          p_expected_publication_version: detail.publicationVersion,
        })
      ).error,
    ).not.toBeNull();
  });

  it("lists mixed matches once in first-publication order for visitors and players who started them", async () => {
    const owner = await createVerifiedCreator();
    const learner = await createVerifiedTestUser();
    await saveProfile(owner, "Rotation Coach");
    const prefix = `Rotate ${randomUUID().slice(0, 8)}`;
    const items = [];
    for (const suffix of ["West", "East"]) {
      const content = validContent();
      content.source.player = `${prefix} ${suffix}`;
      items.push(selected(await publishScenarioFixture(owner, content)));
    }
    const older = await publishPlaylist(owner, items, "Original order");
    const newer = await publishPlaylist(owner, items, "Newest collection");
    const edited = await savePlaylist(owner, older, {
      ...older.draft.content,
      title: "Updated collection",
      items: [...items].reverse(),
    });
    const updated = await publishReviewed(
      owner,
      await reviewPlaylist(owner, edited),
    );
    await startPlaylist(learner, updated);
    for (const client of [createLocalTestClient(), learner.client]) {
      const filter = { p_query: prefix, p_limit: 1 };
      const first = await rpc<LibraryPlaylistResponse>(
        client,
        "list_library_playlists",
        filter,
      );
      expect(first.playlists.map((item) => item.id)).toEqual([newer.id]);
      expect(first.nextCursor).toBeTruthy();
      const last = await rpc<LibraryPlaylistResponse>(
        client,
        "list_library_playlists",
        {
          ...filter,
          p_cursor: first.nextCursor,
        },
      );
      expect(last.playlists).toMatchObject([
        { id: older.id, title: "Updated collection", itemCount: 2 },
      ]);
      expect(last.nextCursor).toBeNull();
      const detail = await rpc<PlaylistDetail>(client, "get_library_playlist", {
        p_playlist_id: last.playlists[0].id,
      });
      expect(detail.items.map((item) => item.scenarioId)).toEqual([
        items[1].scenarioId,
        items[0].scenarioId,
      ]);
    }
  });

  it("keeps published order and credit frozen while drafts, profiles, and source players change", async () => {
    const owner = await createVerifiedCreator();
    const originalProfile = await saveProfile(owner, "Original Coach");
    const player = `Historical ${randomUUID()}`;
    const content = validContent();
    content.source.player = player;
    let one = await publishScenarioFixture(owner, content);
    const two = await publishScenarioFixture(owner);
    let playlist = await publishPlaylist(
      owner,
      [selected(one), selected(two)],
      "Original order",
    );
    const old = await rpc<PlaylistDetail>(
      owner.client,
      "get_library_playlist",
      { p_playlist_id: playlist.id },
    );
    const publishedRevision = playlist.revision;
    const originalSelection = selected(one);
    const changed = structuredClone(one.draft.content);
    changed.source.player = `Replacement ${randomUUID()}`;
    changed.title = "New source title";
    one = await republishScenario(
      owner,
      await saveDraftFixture(owner, one, changed),
    );
    playlist = await savePlaylist(owner, playlist, {
      ...playlist.draft.content,
      title: "New order",
      items: [selected(two), originalSelection],
    });
    expect(playlist.items[1].currentVersion).toBe(
      one.publication.currentVersion,
    );
    expect(playlist.items[1].selection.scenarioVersion).not.toBe(
      one.publication.currentVersion,
    );
    expect(
      await rpc<PlaylistDetail>(owner.client, "get_library_playlist", {
        p_playlist_id: playlist.id,
      }),
    ).toEqual(old);
    const historicalPlayer = old.players.find(
      (item) => item.displayName === player,
    )!;
    expect(
      await rpc(owner.client, "get_library_player", {
        p_player_id: historicalPlayer.id,
      }),
    ).toEqual(historicalPlayer);
    expect(
      (
        await rpc<LibraryPlaylistResponse>(
          owner.client,
          "list_library_playlists",
          { p_player_id: historicalPlayer.id },
        )
      ).playlists.map((item) => item.id),
    ).toContain(playlist.id);
    playlist = await reviewPlaylist(owner, playlist, originalProfile);
    // A current review and a fresh request isolate the revision check.
    const stale = await owner.client.rpc("publish_creator_playlist", {
      ...publishArgs(playlist),
      p_expected_revision: publishedRevision,
    });
    expect(stale.error?.message).toBe("PLAYLIST_CONFLICT");
    expect(
      await rpc(owner.client, "get_library_playlist", {
        p_playlist_id: playlist.id,
      }),
    ).toEqual(old);
    expect(
      await rpc(owner.client, "get_creator_playlist", {
        p_playlist_id: playlist.id,
      }),
    ).toMatchObject({ revision: playlist.revision, review: playlist.review });
    const outdatedReview = publishArgs(playlist);
    const newerProfile = await saveProfile(
      owner,
      "New Coach",
      originalProfile.revision,
    );
    expect(
      (await owner.client.rpc("publish_creator_playlist", outdatedReview)).error
        ?.message,
    ).toBe("REVIEW_REQUIRED");
    expect(
      (
        await owner.client.rpc("review_creator_playlist", {
          p_playlist_id: playlist.id,
          p_request_id: randomUUID(),
          p_expected_revision: playlist.revision,
          p_profile_revision: originalProfile.revision,
          p_checklist: playlistChecklist(),
        })
      ).error?.message,
    ).toBe("CREATOR_PROFILE_CONFLICT");
    playlist = await publishReviewed(
      owner,
      await reviewPlaylist(owner, playlist, newerProfile),
    );
    const latest = await rpc<PlaylistDetail>(
      owner.client,
      "get_library_playlist",
      { p_playlist_id: playlist.id },
    );
    expect(latest.publicationVersion).not.toBe(old.publicationVersion);
    expect(latest.credit.displayName).toBe("New Coach");
    expect(latest.items.map((item) => item.scenarioId)).toEqual([
      two.id,
      one.id,
    ]);
    expect(latest.items[1].title).toBe(old.items[0].title);
    const same = await publishReviewed(
      owner,
      await reviewPlaylist(owner, playlist),
    );
    expect(same.publication.currentVersion).not.toBe(latest.publicationVersion);
  });

  it("permanently blocks a withdrawn publication even when its exact source version returns", async () => {
    const owner = await createVerifiedCreator();
    await saveProfile(owner);
    let scenario = await publishScenarioFixture(owner);
    let playlist = await publishPlaylist(owner, [selected(scenario)]);
    const originalVersion = playlist.publication.currentVersion;
    playlist = await reviewPlaylist(owner, playlist);
    const staleReview = publishArgs(playlist);
    scenario = await withdrawScenario(owner, scenario);
    expect(
      (
        await owner.client.rpc("get_library_playlist", {
          p_playlist_id: playlist.id,
        })
      ).error?.message,
    ).toBe("PLAYLIST_UNAVAILABLE");
    scenario = await republishScenario(owner, scenario);
    expect(scenario.publication.currentVersion).toBe("creator-1");
    const blocked = await rpc<CreatorPlaylistSnapshot>(
      owner.client,
      "get_creator_playlist",
      { p_playlist_id: playlist.id },
    );
    expect(blocked.publication.availability).toBe("blocked");
    expect(blocked.publication.currentVersion).toBe(originalVersion);
    const learner = await createVerifiedTestUser();
    const unavailableStart = await learner.client.rpc(
      "start_playlist_training_session",
      startArgs(blocked),
    );
    expect(unavailableStart.error?.message).toBe("PLAYLIST_UNAVAILABLE");
    expect(await rpc(learner.client, "list_training_sessions")).toMatchObject({
      sessions: [],
    });
    expect(
      (await owner.client.rpc("publish_creator_playlist", staleReview)).error
        ?.message,
    ).toBe("REVIEW_REQUIRED");
    playlist = await publishReviewed(
      owner,
      await reviewPlaylist(owner, blocked),
    );
    expect(playlist.publication.availability).toBe("available");
    expect(playlist.publication.currentVersion).not.toBe(originalVersion);
    expect((await startPlaylist(learner, playlist)).created).toBe(true);
    const withdrawn = await rpc<PlaylistMutationResponse>(
      owner.client,
      "unpublish_creator_playlist",
      {
        p_playlist_id: playlist.id,
        p_request_id: randomUUID(),
        p_expected_revision: playlist.revision,
      },
    );
    const unavailable = await owner.client.rpc("get_library_playlist", {
      p_playlist_id: playlist.id,
    });
    const unknown = await owner.client.rpc("get_library_playlist", {
      p_playlist_id: randomUUID(),
    });
    expect(unavailable.error).toEqual(unknown.error);
    expect(withdrawn.playlist.review).toBeNull();
  });

  it("preserves retry receipts and filter-bound pagination after anchor withdrawal", async () => {
    const owner = await createVerifiedCreator();
    const request = {
      p_request_id: randomUUID(),
      p_expected_revision: 0,
      p_display_name: "Retry Coach",
    };
    const first = await rpc<CreatorProfileMutationResponse>(
      owner.client,
      "save_creator_profile",
      request,
    );
    expect(
      (
        await rpc<CreatorProfileMutationResponse>(
          owner.client,
          "save_creator_profile",
          request,
        )
      ).replayed,
    ).toBe(true);
    expect(
      (
        await owner.client.rpc("save_creator_profile", {
          ...request,
          p_display_name: "Different Coach",
        })
      ).error?.message,
    ).toBe("IDEMPOTENCY_CONFLICT");
    const source = validContent();
    source.source.player = `Cursor ${randomUUID()}`;
    const scenario = await publishScenarioFixture(owner, source);
    const playlists = [];
    for (let index = 0; index < 3; index++)
      playlists.push(
        await publishPlaylist(
          owner,
          [selected(scenario)],
          `Cursor list ${index}`,
        ),
      );
    const page = await rpc<LibraryPlaylistResponse>(
      owner.client,
      "list_library_playlists",
      { p_query: source.source.player, p_limit: 1 },
    );
    expect(page.nextCursor).toBeTruthy();
    const anchor = playlists.find((item) => item.id === page.playlists[0].id)!;
    await rpc(owner.client, "unpublish_creator_playlist", {
      p_playlist_id: anchor.id,
      p_request_id: randomUUID(),
      p_expected_revision: anchor.revision,
    });
    const next = await rpc<LibraryPlaylistResponse>(
      owner.client,
      "list_library_playlists",
      { p_query: source.source.player, p_limit: 50, p_cursor: page.nextCursor },
    );
    expect(new Set(next.playlists.map((item) => item.id))).toEqual(
      new Set(
        playlists
          .filter((item) => item.id !== anchor.id)
          .map((item) => item.id),
      ),
    );
    expect(
      (
        await owner.client.rpc("list_library_playlists", {
          p_query: "different",
          p_cursor: page.nextCursor,
        })
      ).error?.message,
    ).toBe("INVALID_REQUEST");
    expect(
      (
        await owner.client.rpc("list_creator_playlists", {
          p_cursor: page.nextCursor,
        })
      ).error?.message,
    ).toBe("INVALID_REQUEST");
    expect(first.profile.revision).toBe(1);
  });
});
