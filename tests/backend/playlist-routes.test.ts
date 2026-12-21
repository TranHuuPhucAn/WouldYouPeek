import { describe, it, expect, beforeEach } from "vitest";
import { signInCreator, rpc } from "../supabase-boundary";
import * as profile from "@/app/api/account/creator-profile/route";
import * as library from "@/app/api/library/playlists/route";
import * as owner from "@/app/api/creator/playlists/route";
import * as detail from "@/app/api/creator/playlists/[id]/route";
import * as review from "@/app/api/creator/playlists/[id]/review/route";
import { playlistId } from "./helpers/playlist";
const origin = "http://127.0.0.1:3000",
  ctx = { params: Promise.resolve({ id: playlistId }) };
function request(path: string, body: unknown, originHeader = origin) {
  return new Request(`${origin}${path}`, {
    method: "POST",
    headers: { Origin: originHeader, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
beforeEach(signInCreator);
describe("playlist route boundaries", () => {
  it("rejects repeated or private query fields before service calls", async () => {
    for (const q of [
      "query=a&query=b",
      "playerId=a&playerId=b",
      "creatorId=private",
      "limit=100",
    ]) {
      expect(
        (await library.GET(new Request(`${origin}/api/library/playlists?${q}`)))
          .status,
      ).toBe(400);
    }
    expect(rpc("list_library_playlists")).not.toHaveBeenCalled();
    expect(
      (
        await profile.GET(
          new Request(`${origin}/api/account/creator-profile?owner=private`),
        )
      ).status,
    ).toBe(400);
  });
  it("forwards only supported listing parameters and disables shared caching", async () => {
    const cursor = Buffer.from(
      JSON.stringify({
        v: 1,
        kind: "library-playlists",
        filter: { query: "tenz", playerId: playlistId },
        at: "2026-12-01T00:00:00Z",
        id: playlistId,
      }),
    ).toString("base64url");
    const page = { playlists: [], nextCursor: null };
    rpc("list_library_playlists").mockImplementation(
      ({ p_query, p_player_id, p_cursor }) =>
        p_query === "tenz" && p_player_id === playlistId && p_cursor === cursor
          ? page
          : { error: { message: "INVALID_REQUEST" } },
    );
    const result = await library.GET(
      new Request(
        `${origin}/api/library/playlists?query=TenZ&playerId=${playlistId}&cursor=${cursor}`,
      ),
    );
    expect(result.status).toBe(200);
    expect(result.headers.get("cache-control")).toContain("no-store");
    expect(await result.json()).toEqual(page);
    rpc("list_creator_playlists").mockImplementation(({ p_query, p_status }) =>
      p_query === "Team play" && p_status === "withdrawn"
        ? page
        : { error: { message: "INVALID_REQUEST" } },
    );
    const filtered = await owner.GET(
      new Request(
        `${origin}/api/creator/playlists?status=withdrawn&query=Team+play`,
      ),
    );
    expect(await filtered.json()).toEqual(page);
  });
  it("requires same-origin JSON on all playlist/profile edits", async () => {
    for (const operation of [
      () =>
        profile.PUT(
          request("/api/account/creator-profile", {}, "https://other.example"),
        ),
      () =>
        owner.POST(
          request("/api/creator/playlists", {}, "https://other.example"),
        ),
      () =>
        detail.PUT(
          request("/api/creator/playlists/x", {}, "https://other.example"),
          ctx,
        ),
      () =>
        review.POST(
          request(
            "/api/creator/playlists/x/review",
            {},
            "https://other.example",
          ),
          ctx,
        ),
    ])
      expect((await operation()).status).toBe(400);
    expect(rpc("save_creator_profile")).not.toHaveBeenCalled();
    expect(rpc("create_creator_playlist")).not.toHaveBeenCalled();
    expect(rpc("save_creator_playlist")).not.toHaveBeenCalled();
    expect(rpc("review_creator_playlist")).not.toHaveBeenCalled();
  });
  it("bounds profile and playlist request bodies", async () => {
    expect(
      (
        await profile.PUT(
          request("/api/account/creator-profile", {
            displayName: "a".repeat(4096),
          }),
        )
      ).status,
    ).toBe(413);
    expect(
      (
        await detail.PUT(
          request("/api/creator/playlists/x", {
            description: "a".repeat(16384),
          }),
          ctx,
        )
      ).status,
    ).toBe(413);
    expect(rpc("save_creator_playlist")).not.toHaveBeenCalled();
    expect(rpc("save_creator_profile")).not.toHaveBeenCalled();
  });
});
