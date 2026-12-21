import "server-only";
import { UUID_PATTERN } from "@/lib/validation";
import { isScenarioId, normalizeScenarioId } from "@/lib/scenario-id";
import { ApiError } from "@/server/http";
import type {
  StartSessionRequest,
  AnswerSessionRequest,
  AdvanceSessionRequest,
  EndSessionRequest,
  SessionTarget,
} from "@/contracts/session";
export { UUID_PATTERN } from "@/lib/validation";
export function parseUuid(value: unknown): string {
  if (typeof value !== "string" || !UUID_PATTERN.test(value))
    throw new ApiError(
      "INVALID_REQUEST",
      "A valid record identifier is required.",
    );
  return value;
}
function object(value: unknown, keys: string[]): Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== keys.length ||
    !keys.every((key) => key in value)
  )
    throw new ApiError(
      "INVALID_REQUEST",
      "Send only the requested command fields.",
    );
  return value as Record<string, unknown>;
}
function revision(value: unknown): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > 2_147_483_647
  )
    throw new ApiError(
      "INVALID_REQUEST",
      "A valid saved session revision is required.",
    );
  return value;
}
export function parseStartSession(value: unknown): StartSessionRequest {
  const raw =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  if (Object.hasOwn(raw, "replaceSessionId")) {
    const { replaceSessionId, rememberReplacement, ...command } = raw;
    if (
      rememberReplacement !== undefined &&
      typeof rememberReplacement !== "boolean"
    )
      throw new ApiError(
        "INVALID_REQUEST",
        "Choose whether to remember replacement.",
      );
    return {
      ...parseStartSession(command),
      ...(rememberReplacement && { rememberReplacement: true }),
      replaceSessionId: parseUuid(replaceSessionId).toLowerCase(),
    };
  }
  if (!Object.hasOwn(raw, "target")) {
    const input = object(value, ["requestId"]);
    return { requestId: parseUuid(input.requestId) };
  }
  const target = parseSessionTarget(raw.target);
  if (
    target.kind === "scenario" &&
    Object.hasOwn(raw, "expectedContentVersion")
  ) {
    const input = object(value, [
      "requestId",
      "target",
      "expectedContentVersion",
    ]);
    const version = input.expectedContentVersion;
    if (typeof version !== "string" || !/^[\w.-]{1,80}$/.test(version))
      throw new ApiError(
        "INVALID_REQUEST",
        "A valid scenario version is required.",
      );
    return {
      requestId: parseUuid(input.requestId),
      target,
      expectedContentVersion: version,
    };
  }
  const input = object(
    value,
    target.kind === "playlist"
      ? ["requestId", "target", "expectedPublicationVersion"]
      : ["requestId", "target"],
  );
  const requestId = parseUuid(input.requestId);
  if (target.kind === "playlist")
    return {
      requestId,
      target,
      expectedPublicationVersion: parseUuid(
        input.expectedPublicationVersion,
      ).toLowerCase(),
    };
  return { requestId, target };
}
export function parseSessionTarget(value: unknown): SessionTarget {
  if (value && typeof value === "object" && "kind" in value) {
    if (value.kind === "demo") {
      object(value, ["kind"]);
      return { kind: "demo" };
    }
    if (value.kind === "playlist") {
      const target = object(value, ["kind", "playlistId"]);
      return {
        kind: "playlist",
        playlistId: parseUuid(target.playlistId).toLowerCase(),
      };
    }
  }
  const target = object(value, ["kind", "scenarioId"]);
  if (target.kind !== "scenario" || !isScenarioId(target.scenarioId))
    throw new ApiError("INVALID_REQUEST", "Choose a valid session target.");
  return {
    kind: "scenario",
    scenarioId: normalizeScenarioId(target.scenarioId),
  };
}
export function parseAnswerCommand(value: unknown): AnswerSessionRequest {
  const input = object(value, ["optionId", "requestId", "expectedRevision"]);
  if (
    typeof input.optionId !== "string" ||
    !/^[a-z0-9-]{1,100}$/i.test(input.optionId)
  )
    throw new ApiError("INVALID_REQUEST", "Choose a valid option.");
  return {
    optionId: input.optionId,
    requestId: parseUuid(input.requestId),
    expectedRevision: revision(input.expectedRevision),
  };
}
export function parseAdvanceCommand(value: unknown): AdvanceSessionRequest {
  const input = object(value, ["fromItemId", "requestId", "expectedRevision"]);
  return {
    fromItemId: parseUuid(input.fromItemId),
    requestId: parseUuid(input.requestId),
    expectedRevision: revision(input.expectedRevision),
  };
}
export function parseHistoryCursor(value?: unknown): string | null {
  return value === undefined || value === null ? null : parseUuid(value);
}
export function parseEndCommand(value: unknown): EndSessionRequest {
  const input = object(value, ["requestId", "expectedRevision"]);
  return {
    requestId: parseUuid(input.requestId),
    expectedRevision: revision(input.expectedRevision),
  };
}
