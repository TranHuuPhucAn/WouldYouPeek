import { hasValidScenarioCount } from "./scenario-count";
import { compareSessionDates } from "@/lib/session/compare-session-dates";
import type { SessionItem, SessionSnapshot } from "@/contracts/session";
import { isOneOf, isUuid } from "@/lib/validation";

export const isSessionDate = (value: unknown): value is string =>
  typeof value === "string" &&
  /^\d{4}-\d\d-\d\dT/.test(value) &&
  Number.isFinite(Date.parse(value));

export function readSessionSnapshot(
  input: Record<string, unknown>,
  metadata: Pick<SessionSnapshot, "target" | "title" | "playlist">,
  readItem: (value: unknown) => SessionItem,
  invalid: () => never,
): SessionSnapshot {
  const {
    id,
    createdAt,
    updatedAt,
    completedAt,
    endedAt,
    phase,
    status,
    revision,
    currentIndex,
    replayRevisions = 0,
  } = input;
  if (
    !isUuid(id) ||
    !isSessionDate(createdAt) ||
    !isSessionDate(updatedAt) ||
    (completedAt !== null && !isSessionDate(completedAt)) ||
    (endedAt !== null && !isSessionDate(endedAt)) ||
    !isOneOf(phase, ["setup", "review", "ended", "completed"]) ||
    !isOneOf(status, ["in_progress", "ended", "completed"]) ||
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision) ||
    typeof replayRevisions !== "number" ||
    !Number.isSafeInteger(replayRevisions) ||
    replayRevisions < 0 ||
    (currentIndex !== null &&
      (typeof currentIndex !== "number" ||
        !Number.isSafeInteger(currentIndex))) ||
    !Array.isArray(input.items)
  )
    return invalid();

  let scenarioOwner: SessionSnapshot["scenarioOwner"];
  if (input.scenarioOwner !== undefined) {
    if (phase !== "setup" || metadata.target.kind === "scenario")
      return invalid();
    const owner = input.scenarioOwner;
    if (owner === null) scenarioOwner = null;
    else if (
      typeof owner === "object" &&
      "id" in owner &&
      isUuid(owner.id) &&
      owner.id !== id &&
      "title" in owner &&
      typeof owner.title === "string" &&
      "revision" in owner &&
      typeof owner.revision === "number" &&
      Number.isSafeInteger(owner.revision) &&
      owner.revision >= 0
    )
      scenarioOwner = {
        id: owner.id,
        title: owner.title,
        revision: owner.revision,
      };
    else return invalid();
  }
  const total = input.items.length;
  if (!hasValidScenarioCount(total, metadata)) return invalid();

  let lastAnswerAt = createdAt;
  if (compareSessionDates(updatedAt, lastAnswerAt) < 0) return invalid();
  const itemIds = new Set<string>();
  const challengeIds = new Set<string>();
  const answerIds = new Set<string>();
  const items = Array.from(input.items, (raw, index) => {
    const item = readItem(raw);
    if (
      item.position !== index ||
      itemIds.has(item.id) ||
      challengeIds.has(item.challenge.id)
    )
      return invalid();
    itemIds.add(item.id);
    challengeIds.add(item.challenge.id);
    if (item.answer !== null) {
      const { id, answeredAt } = item.answer;
      const answerId = id.toLowerCase();
      if (
        answerIds.size !== index ||
        answerIds.has(answerId) ||
        !isSessionDate(answeredAt)
      )
        return invalid();
      if (
        compareSessionDates(answeredAt, lastAnswerAt) < 0 ||
        compareSessionDates(answeredAt, updatedAt) > 0
      )
        return invalid();
      lastAnswerAt = answeredAt;
      answerIds.add(answerId);
    }
    return item;
  });
  if (
    metadata.target.kind === "scenario" &&
    items[0].challenge.id !== metadata.target.scenarioId
  )
    return invalid();

  const answered = answerIds.size;
  const checkpointRevision = revision - replayRevisions;
  switch (phase) {
    case "completed":
      if (
        status !== phase ||
        currentIndex !== null ||
        endedAt !== null ||
        completedAt === null ||
        compareSessionDates(completedAt, lastAnswerAt) < 0 ||
        compareSessionDates(completedAt, updatedAt) > 0 ||
        answered !== total ||
        checkpointRevision !== total * 2
      )
        return invalid();
      break;
    case "ended":
      if (
        status !== phase ||
        currentIndex !== null ||
        completedAt !== null ||
        endedAt === null ||
        compareSessionDates(endedAt, updatedAt) !== 0 ||
        answered === total ||
        !(
          checkpointRevision === answered * 2 + 1 ||
          (answered > 0 && checkpointRevision === answered * 2)
        )
      )
        return invalid();
      break;
    default: {
      if (
        status !== "in_progress" ||
        completedAt !== null ||
        endedAt !== null ||
        currentIndex === null ||
        currentIndex < 0 ||
        currentIndex >= total
      )
        return invalid();
      const currentAnswered = phase === "review" ? 1 : 0;
      if (
        answered !== currentIndex + currentAnswered ||
        checkpointRevision !== currentIndex * 2 + currentAnswered
      )
        return invalid();
    }
  }
  return {
    id,
    ...metadata,
    ...(scenarioOwner !== undefined && { scenarioOwner }),
    ...(replayRevisions && { replayRevisions }),
    createdAt,
    updatedAt,
    completedAt,
    endedAt,
    phase,
    status,
    revision,
    currentIndex,
    items,
  };
}
