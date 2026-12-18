import { listPublishedPlaylists } from "@/server/playlists/service";
import { handleRoute, readQueryParams } from "@/server/http";
export async function GET(request: Request) {
  return handleRoute(() => {
    const p = readQueryParams(request, [
      "query",
      "playerId",
      "cursor",
      "untouched",
    ]);
    return listPublishedPlaylists({
      query: p.get("query"),
      playerId: p.get("playerId"),
      cursor: p.get("cursor"),
      untouched: p.get("untouched") === "1",
    });
  });
}
