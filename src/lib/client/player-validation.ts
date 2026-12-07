import { isUuid } from "@/lib/validation";
import type { PlayerSummary } from "@/contracts/player";
import { PLAYER_DISPLAY_MAX_CODE_POINTS } from "@/lib/players/identity";
import { invalidResponse, isRecord } from "./challenge-validation";

export function parsePlayerSummary(value: unknown): PlayerSummary {
  if (
    !isRecord(value) ||
    Object.keys(value).length !== 2 ||
    !isUuid(value.id) ||
    typeof value.displayName !== "string" ||
    !value.displayName.trim() ||
    [...value.displayName].length > PLAYER_DISPLAY_MAX_CODE_POINTS ||
    /[\u0000-\u001f\u007f-\u009f]/.test(value.displayName)
  )
    invalidResponse();
  return { id: value.id, displayName: value.displayName };
}
