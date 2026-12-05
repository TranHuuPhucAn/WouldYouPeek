import type { SessionTarget } from "@/contracts/session";
import { parsePlaylistSessionMetadata } from "@/lib/client/playlist-validation";
import { isScenarioId } from "@/lib/scenario-id";
import { isUuid } from "@/lib/validation";
import { isRecord, invalidResponse } from "@/lib/client/challenge-validation";

export function parseSessionTarget(value: unknown): SessionTarget {
  if (!isRecord(value)) invalidResponse();
  if (value.kind === "demo" && Object.keys(value).length === 1)
    return { kind: "demo" };
  if (
    value.kind === "scenario" &&
    isScenarioId(value.scenarioId) &&
    Object.keys(value).length === 2
  )
    return { kind: "scenario", scenarioId: value.scenarioId };
  if (
    value.kind === "playlist" &&
    isUuid(value.playlistId) &&
    Object.keys(value).length === 2
  )
    return { kind: "playlist", playlistId: value.playlistId };
  return invalidResponse();
}

export function readSessionMetadata({
  title,
  playlist,
  target: rawTarget,
}: Record<string, unknown>) {
  const target = parseSessionTarget(rawTarget);
  if (typeof title !== "string" || !title.trim() || title.length > 300)
    return invalidResponse();
  if (target.kind === "playlist")
    return { target, title, playlist: parsePlaylistSessionMetadata(playlist) };
  if (playlist !== undefined) return invalidResponse();
  return { target, title };
}
