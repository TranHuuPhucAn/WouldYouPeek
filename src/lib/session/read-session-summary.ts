import type { SessionSummary } from "@/contracts/session";
import { isUuid, isOneOf } from "@/lib/validation";
import { hasValidSessionSummaryDates } from "./compare-session-dates";
import { isSessionDate } from "./read-session-snapshot";

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

export function readSessionSummary(
  value: Record<string, unknown>,
  metadata: Pick<SessionSummary, "target" | "title" | "playlist">,
  invalid: () => never,
): SessionSummary {
  if (
    !isUuid(value.id) ||
    !isOneOf(value.status, ["in_progress", "completed", "ended"]) ||
    !isCount(value.answeredCount) ||
    !isCount(value.totalCount) ||
    value.totalCount === 0 ||
    value.totalCount > 100 ||
    value.answeredCount > value.totalCount ||
    !isSessionDate(value.createdAt) ||
    !isSessionDate(value.updatedAt) ||
    (value.completedAt !== null && !isSessionDate(value.completedAt)) ||
    (value.endedAt !== null && !isSessionDate(value.endedAt)) ||
    !hasValidSessionSummaryDates(
      value.createdAt,
      value.updatedAt,
      value.completedAt,
      value.endedAt,
    ) ||
    (value.status === "completed"
      ? value.completedAt === null ||
        value.answeredCount !== value.totalCount ||
        value.endedAt !== null
      : value.status === "ended"
        ? value.endedAt === null ||
          value.completedAt !== null ||
          value.answeredCount >= value.totalCount
        : value.completedAt !== null || value.endedAt !== null)
  )
    return invalid();
  if (
    (metadata.target.kind === "scenario" && value.totalCount !== 1) ||
    (metadata.target.kind === "playlist" &&
      (!metadata.playlist ||
        value.totalCount > 20 ||
        metadata.playlist.players.length > value.totalCount))
  )
    return invalid();
  const {
    id,
    status,
    answeredCount,
    totalCount,
    createdAt,
    updatedAt,
    completedAt,
    endedAt,
  } = value;
  return {
    id,
    ...metadata,
    status,
    answeredCount,
    totalCount,
    createdAt,
    updatedAt,
    completedAt,
    endedAt,
  };
}
