import type { CardProgress } from "./progress";
import type { LibraryScenarioPreview } from "./library";

export const TENZ_PLAYER_ID = "76af0a04-4751-4d26-9233-183a252e124b";
export type PlayerSummary = { id: string; displayName: string };
export const LIBRARY_ROW_LIMIT = 6;
export type PlayerGroup = {
  player: PlayerSummary;
  scenarioCount: number;
  scenarios: (LibraryScenarioPreview & CardProgress)[];
  /** Only Library rows include a continuation for this player's Scenarios. */
  nextCursor?: string | null;
};
export type PlayerListResponse = {
  players: PlayerGroup[];
  nextCursor: string | null;
};

export function isPlayerRowCursor(
  value: unknown,
): value is string | null | undefined {
  return (
    value == null ||
    (typeof value === "string" && /^[A-Za-z0-9_-]{1,1024}$/.test(value))
  );
}
