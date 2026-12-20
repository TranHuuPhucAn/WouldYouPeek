import "server-only";
import { get } from "node:http";
import { headers } from "next/headers";

type Read =
  | "library-initial"
  | "library-playlists-initial"
  | "creator-initial"
  | "creator-playlists-initial"
  | "preferences-initial";

// Only the disposable review process enables this callback. The browser
// cannot select a destination or send arbitrary data to the local socket.
export async function initialRead<T>(operation: Read, load: () => Promise<T>) {
  if (
    process.env.WYP_DEPLOYMENT_MODE === "local" &&
    process.env.WYP_REVIEW_READS === "1"
  ) {
    const nonce = (await headers()).get("x-review-read");
    if (nonce && /^[0-9a-f-]{36}$/.test(nonce)) {
      const proceed = await new Promise<boolean>((resolve) => {
        const req = get(
          {
            socketPath: "reads.sock",
            path: "/" + operation + "/" + nonce,
            agent: false,
            signal: AbortSignal.timeout(121000),
          },
          (res) => {
            res.resume();
            resolve(res.statusCode === 204);
          },
        );
        req.on("error", () => resolve(false));
      });
      if (!proceed) throw new Error("Review read unavailable.");
    }
  }
  return load();
}
