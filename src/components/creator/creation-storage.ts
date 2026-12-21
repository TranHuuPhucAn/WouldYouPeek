import type { CreatorDraftContent } from "@/contracts/creator";
import {
  isRecoverableDraft,
  parseYouTubeSource,
  type VideoCredit,
} from "@/lib/creator/content";
import type { CurrentScore, RoundDetails } from "./SourceAndRound";

export const labels = {
  source: "Source",
  marks: "Timing",
  basic: "Details",
  decision: "Decision",
  result: "Result",
};
export const steps = Object.keys(labels) as CreationSection[];

export const sections = {
  source: "01 · Source and round",
  marks: "02 · Mark and review",
  basic: "03 · Basic information",
  result: "05 · Continuation and Result",
  decision: "04 · Setup and Decision Point",
};

export type CreationSection = keyof typeof sections;

export type ScenarioCreationState = {
  requestId?: string;
  furthest?: CreationSection;
  section: CreationSection;
  draft: CreatorDraftContent;
  url: string;
  details: RoundDetails;
  score: CurrentScore;
  credit: Partial<VideoCredit> | null;
};

export function creationKey(creatorId?: string) {
  return `wyp:creation:v1:${creatorId ?? "sample"}`;
}

export function recoverCreation(key: string): ScenarioCreationState | null {
  try {
    const saved = localStorage.getItem(key);
    if (saved) {
      const work: ScenarioCreationState = JSON.parse(saved);
      if (
        Object.hasOwn(sections, work.section) &&
        (work.section === "source" || work.credit) &&
        isRecoverableDraft(work.draft) &&
        work.draft.options.length >= 2 &&
        typeof work.url === "string" &&
        typeof work.score.team === "string" &&
        typeof work.score.opponents === "string" &&
        [
          work.details.player,
          work.details.agent,
          work.details.map,
          ...Object.values(work.credit ?? {}),
        ].every((value) => typeof value === "string") &&
        (work.credit === null || parseYouTubeSource(work.url))
      )
        return work;
    }
  } catch {
    // Storage may be unavailable or contain unreadable data.
  }
  return null;
}

// Another tab may already have started a different scenario.
export function clearCreation(key: string, requestId?: string) {
  const saved = localStorage.getItem(key);
  if (saved && JSON.parse(saved).requestId === requestId)
    localStorage.removeItem(key);
}
