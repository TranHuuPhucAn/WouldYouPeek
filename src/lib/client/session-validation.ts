import { readSessionMetadata } from "@/lib/session/read-session-metadata";
import { readSessionSummary } from "@/lib/session/read-session-summary";
import type { SessionSummary } from "@/contracts/session";
import { isRecord, invalidResponse } from "./challenge-validation";

export {
  parseSessionTarget,
  readSessionMetadata as sessionMetadata,
} from "@/lib/session/read-session-metadata";

export function parseSessionSummary(value: unknown): SessionSummary {
  if (!isRecord(value)) invalidResponse();
  return readSessionSummary(value, readSessionMetadata(value), invalidResponse);
}
