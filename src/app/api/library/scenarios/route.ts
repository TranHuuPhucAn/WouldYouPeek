import { getLibrary } from "@/server/library/service";
import { handleRoute, readQueryParams } from "@/server/http";
export async function GET(request: Request) {
  return handleRoute(() => {
    const query = readQueryParams(request, ["playerId", "cursor", "untouched"]);
    return getLibrary({
      playerId: query.get("playerId"),
      untouched: query.get("untouched") === "1",
      cursor: query.get("cursor"),
    });
  });
}
