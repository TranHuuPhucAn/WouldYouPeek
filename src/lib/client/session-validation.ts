import { parsePlaylistSessionMetadata } from "./playlist-validation";
import { isScenarioId } from "@/lib/scenario-id";
import { readSessionSummary } from "@/lib/session/read-session-summary";
import { isUuid } from "@/lib/validation";
import type { SessionSummary, SessionTarget } from "@/contracts/session";
import { isRecord, invalidResponse } from "./challenge-validation";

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
function requireTitle(value: unknown): asserts value is string {
  if (typeof value !== "string" || !value.trim() || value.length > 300)
    invalidResponse();
}
export function sessionMetadata(value: Record<string, unknown>) {
  const target = parseSessionTarget(value.target);
  const title = value.title;
  requireTitle(title);
  const playlist =
    target.kind === "playlist"
      ? parsePlaylistSessionMetadata(value.playlist)
      : undefined;
  if (!playlist && value.playlist !== undefined) invalidResponse();
  return { target, title, ...(playlist && { playlist }) };
}

export function parseSessionSummary(value: unknown): SessionSummary {
  if (!isRecord(value)) invalidResponse();
  return readSessionSummary(value, sessionMetadata(value), invalidResponse);
}
