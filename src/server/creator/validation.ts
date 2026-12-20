import "server-only";
import { parsePlaylistCursor } from "@/server/playlists/cursors";
import { ApiError } from "@/server/http";
import { parseUuid } from "@/server/training/validation";
import {
  normalizeDraftContent,
  validateDraftContent,
  validatePublishContent,
} from "@/lib/creator/content";
import {
  REVIEW_CHECKLIST_KEYS,
  type CreateDraftRequest,
  type CreatorDraftContent,
  type CreatorFilter,
  type ReviewChecklist,
  type SaveDraftRequest,
} from "@/contracts/creator";

export function commandObject(
  value: unknown,
  keys: string[],
): Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== keys.length ||
    !keys.every((k) => Object.hasOwn(value, k))
  )
    throw new ApiError(
      "INVALID_REQUEST",
      "Send only the requested command fields.",
    );
  return value as Record<string, unknown>;
}
export function parseRevision(value: unknown): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > 2_147_483_647
  )
    throw new ApiError(
      "INVALID_REQUEST",
      "A valid saved revision is required.",
    );
  return value;
}
export function parseCreatorId(value: unknown): string {
  return parseUuid(value).toLowerCase();
}
export function parseCreatorFilter(value?: unknown): CreatorFilter {
  if (value === undefined || value === null) return "all";
  if (
    typeof value !== "string" ||
    !["all", "unpublished", "published", "withdrawn"].includes(value)
  )
    throw new ApiError(
      "INVALID_REQUEST",
      "Choose a supported publication filter.",
    );
  return value as CreatorFilter;
}
export function parseTitleQuery(value?: string | null) {
  const title = value?.trim() ?? "";
  if ([...title].length > 120 || /[\x00-\x1f\x7f]/.test(title))
    throw new ApiError(
      "INVALID_REQUEST",
      "Search with a title of at most 120 characters.",
    );
  return title;
}
export function parseCreatorCursor(
  value: unknown,
  status: CreatorFilter,
  query: string,
  owner: string,
) {
  if (typeof value === "string" && value.length > 1024)
    throw new ApiError("INVALID_REQUEST", "The page cursor is invalid.");
  return parsePlaylistCursor(value, "creator-scenarios", {
    status,
    query,
    owner,
  });
}
function parseContent(value: unknown, validate: typeof validateDraftContent) {
  const issues = validate(value);
  if (issues.length)
    throw new ApiError(
      "INVALID_REQUEST",
      "Correct the indicated draft fields.",
      { issues },
    );
  return normalizeDraftContent(value as CreatorDraftContent);
}
export function parseCreateDraft(value: unknown): CreateDraftRequest {
  if (!value || typeof value !== "object" || !Object.hasOwn(value, "content"))
    return parseRequestIdCommand(value);
  const input = commandObject(value, ["requestId", "content"]);
  const content = parseContent(input.content, validatePublishContent);
  if (content.source.kind === "uploaded")
    throw new ApiError("INVALID_REQUEST", "Choose a YouTube recording.");
  return { requestId: parseUuid(input.requestId), content };
}
export function parseRequestIdCommand(value: unknown) {
  const input = commandObject(value, ["requestId"]);
  return { requestId: parseUuid(input.requestId) };
}
export function parseSaveDraft(value: unknown): SaveDraftRequest {
  const input = commandObject(value, [
    "requestId",
    "expectedRevision",
    "content",
  ]);
  return {
    requestId: parseUuid(input.requestId),
    expectedRevision: parseRevision(input.expectedRevision),
    content: parseContent(input.content, validateDraftContent),
  };
}
export function parseReviewCommand(value: unknown) {
  const input = commandObject(value, [
    "requestId",
    "expectedRevision",
    "checklist",
  ]);
  const checklist = commandObject(input.checklist, [...REVIEW_CHECKLIST_KEYS]);
  if (!REVIEW_CHECKLIST_KEYS.every((key) => checklist[key] === true))
    throw new ApiError(
      "INVALID_REQUEST",
      "Complete every review acknowledgement.",
    );
  return {
    requestId: parseUuid(input.requestId),
    expectedRevision: parseRevision(input.expectedRevision),
    checklist: checklist as ReviewChecklist,
  };
}
export function parsePublishCommand(value: unknown) {
  const input = commandObject(value, [
    "requestId",
    "expectedRevision",
    "reviewId",
  ]);
  return {
    requestId: parseUuid(input.requestId),
    expectedRevision: parseRevision(input.expectedRevision),
    reviewId: parseUuid(input.reviewId),
  };
}
export function parseUnpublishCommand(value: unknown) {
  const input = commandObject(value, ["requestId", "expectedRevision"]);
  return {
    requestId: parseUuid(input.requestId),
    expectedRevision: parseRevision(input.expectedRevision),
  };
}
export function parseReviewRevision(value: unknown): number {
  if (typeof value === "string" && /^(?:0|[1-9]\d{0,9})$/.test(value))
    return parseRevision(Number(value));
  return parseRevision(value);
}
