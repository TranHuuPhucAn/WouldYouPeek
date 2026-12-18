import { getPlayers } from "@/server/players/service";
import { handleRoute, readQueryParams } from "@/server/http";
export async function GET(request: Request) {
  return handleRoute(() => {
    const query = readQueryParams(request, [
      "query",
      "cursor",
      "untouched",
      "rows",
    ]);
    return getPlayers({
      ...(query.get("rows") === "1" ? { rows: true } : {}),
      query: query.get("query"),
      untouched: query.get("untouched") === "1",
      cursor: query.get("cursor"),
    });
  });
}
