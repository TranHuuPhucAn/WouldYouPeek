import type { LibraryScenarioPreview } from "./library";

export const TENZ_PLAYER_ID = "76af0a04-4751-4d26-9233-183a252e124b";
export type PlayerSummary = { id: string; displayName: string };
export const LIBRARY_ROW_LIMIT = 6;
export type PlayerGroup = {
  player: PlayerSummary;
  scenarioCount: number;
  scenarios: LibraryScenarioPreview[];
  /** Only Library rows include a continuation for this player's Scenarios. */
  nextCursor?: string | null;
};
export type PlayerListResponse = {
  players: PlayerGroup[];
  nextCursor: string | null;
};
