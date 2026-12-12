import { lookupYouTubeSource } from "@/server/creator/service";
import { handleRoute, readQueryParams } from "@/server/http";

export async function GET(request: Request) {
  return handleRoute(() =>
    lookupYouTubeSource(readQueryParams(request, ["videoId"]).get("videoId")),
  );
}
