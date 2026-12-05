import { readSessionMetadata } from "@/lib/session/read-session-metadata";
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
export function sessionMetadata(value: Record<string, unknown>) {
  return readSessionMetadata(
    value,
    parseSessionTarget(value.target),
    invalidResponse,
  );
}

export function parseSessionSummary(value: unknown): SessionSummary {
  if (!isRecord(value)) invalidResponse();
  return readSessionSummary(value, sessionMetadata(value), invalidResponse);
}
