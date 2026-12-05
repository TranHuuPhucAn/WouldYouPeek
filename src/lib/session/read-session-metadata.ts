import type { SessionTarget } from "@/contracts/session";
import { parsePlaylistSessionMetadata } from "@/lib/client/playlist-validation";

export function readSessionMetadata(
  { title, playlist }: Record<string, unknown>,
  target: SessionTarget,
  invalid: () => never,
) {
  if (typeof title !== "string" || !title.trim() || title.length > 300)
    return invalid();
  if (target.kind === "playlist")
    return { target, title, playlist: parsePlaylistSessionMetadata(playlist) };
  if (playlist !== undefined) return invalid();
  return { target, title };
}
