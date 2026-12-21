import { readProgress } from "@/server/library/progress";
import { getLibrary } from "@/server/library/service";
import { handleRoute, readQueryParams } from "@/server/http";
export async function GET(request: Request) {
  return handleRoute(() => {
    const query = readQueryParams(request, [
      "query",
      "playerId",
      "cursor",
      "untouched",
      "progress",
    ]);
    return getLibrary({
      query: query.get("query") ?? undefined,
      playerId: query.get("playerId"),
      progress: readProgress(query),
      untouched: query.get("untouched") === "1",
      cursor: query.get("cursor"),
    });
  });
}
