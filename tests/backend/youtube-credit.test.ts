import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fetchYouTubeCredit } from "@/server/creator/youtube";

beforeEach(() => {
  vi.stubEnv("YOUTUBE_DATA_API_KEY", "test-key");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("requests only the selected video's title, channel and publication date", async () => {
  const provider = vi.fn().mockResolvedValue(
    Response.json({
      items: [
        {
          snippet: {
            title: "Final round",
            channelTitle: "Match archive",
            publishedAt: "2025-08-15T02:30:00Z",
            description: "Not source attribution",
          },
        },
      ],
    }),
  );
  vi.stubGlobal("fetch", provider);
  expect(await fetchYouTubeCredit("Z-y_9qK17Ws")).toEqual({
    title: "Final round",
    uploader: "Match archive",
    publishedDate: "2025-08-15",
  });
  const [url, options] = provider.mock.calls[0];
  expect(Object.fromEntries(new URL(url).searchParams)).toEqual({
    id: "Z-y_9qK17Ws",
    part: "snippet",
    fields: "items(snippet(title,channelTitle,publishedAt))",
  });
  expect(new Headers(options.headers).get("X-Goog-Api-Key")).toBe("test-key");
});

it("preserves partial credits independently of unusable metadata", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      Response.json({
        items: [
          {
            snippet: {
              title: " Match day ",
              channelTitle: null,
              publishedAt: 42,
            },
          },
        ],
      }),
    ),
  );
  expect(await fetchYouTubeCredit("Z-y_9qK17Ws")).toEqual({
    title: "Match day",
  });
});

it("skips the provider without a configured key", async () => {
  vi.stubEnv("YOUTUBE_DATA_API_KEY", undefined);
  const provider = vi.fn();
  vi.stubGlobal("fetch", provider);
  expect(await fetchYouTubeCredit("Z-y_9qK17Ws")).toEqual({});
  expect(provider).not.toHaveBeenCalled();
});

it("keeps provider failures out of the credit fields", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Timeout")));
  expect(await fetchYouTubeCredit("Z-y_9qK17Ws")).toEqual({});
});
