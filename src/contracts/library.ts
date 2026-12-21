import type { CardProgress } from "./progress";
import type { ChallengePreview } from "./challenge";
import type { PlayerSummary } from "./player";
import type { PlaylistPreview } from "./playlist";
export type LibraryScenarioPreview = ChallengePreview & {
  contentVersion: string;
  player: PlayerSummary;
  editorialOrigin: "curated" | "creator";
  provenance: "ai" | "creator" | "ai-assisted";
  publishedAt: string | null;
};
export type LibraryListResponse = {
  scenarios: (LibraryScenarioPreview & CardProgress)[];
  nextCursor: string | null;
};

export type ReplayScenario = Pick<LibraryScenarioPreview, "id" | "title">;
export type ReplayItem = ReplayScenario & {
  kind: "playlist" | "scenario";
  active?: ReplayConfirmation;
};
export type ReplayCardItem =
  | {
      kind: "scenario";
      scenario: LibraryScenarioPreview;
      active?: ReplayConfirmation;
    }
  | { kind: "playlist"; playlist: PlaylistPreview };
export type ReplayConfirmation = { id: string; revision: number };
export type ReplayResult =
  | { oldest: import("./session").SessionSummary }
  | { sessionId: string }
  | { active: ReplayConfirmation & { title: string; fullyAnswered: boolean } }
  | { error: string };
