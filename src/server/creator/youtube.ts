import "server-only";
import { parseVideoCredit } from "@/lib/creator/content";

export async function fetchYouTubeCredit(videoId: string) {
  const key = process.env.YOUTUBE_DATA_API_KEY?.trim();
  if (!key) return {};

  const url = new URL("https://www.googleapis.com/youtube/v3/videos");
  url.search = new URLSearchParams({
    id: videoId,
    part: "snippet",
    fields: "items(snippet(title,channelTitle,publishedAt))",
  }).toString();
  try {
    const response = await fetch(url, {
      headers: { "X-Goog-Api-Key": key },
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
      redirect: "error",
    });
    if (!response.ok) return {};
    const snippet = (await response.json())?.items?.[0]?.snippet;
    return parseVideoCredit({
      title: snippet?.title,
      uploader: snippet?.channelTitle,
      publishedDate:
        typeof snippet?.publishedAt === "string"
          ? snippet.publishedAt.slice(0, 10)
          : undefined,
    });
  } catch {
    // A playable recording can always be credited manually.
    return {};
  }
}
