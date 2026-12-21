import { readProgress } from "@/server/library/progress";
import { listPublishedPlaylists } from "@/server/playlists/service";
import { handleRoute, readQueryParams } from "@/server/http";
export async function GET(request: Request) {
  return handleRoute(() => {
    const p = readQueryParams(request, [
      "query",
      "playerId",
      "cursor",
      "untouched",
      "progress",
    ]);
    return listPublishedPlaylists({
      query: p.get("query"),
      playerId: p.get("playerId"),
      cursor: p.get("cursor"),
      progress: readProgress(p),
      untouched: p.get("untouched") === "1",
    });
  });
}
