import { TENZ_PLAYER_ID, type PlayerGroup } from "@/contracts/player";
import type { CreatorScenarioSnapshot } from "@/contracts/creator";
import type { SessionSnapshot, SessionSummary } from "@/contracts/session";
import {
  libraryEntry,
  makeDraft,
  sampleContent,
  type Publication,
} from "./scenarios";
import { sampleCreator } from "./account";

export const draftId = "10dbd283-5096-42dc-ae5e-e4db63aeda2e";
export type SampleState = {
  drafts: Record<string, CreatorScenarioSnapshot>;
  publications: Record<string, Publication>;
  runs: Record<string, { session: SessionSnapshot; publication: Publication }>;
  lastCommands: Record<string, { requestId: string; result: unknown }>;
};
export function initialState(): SampleState {
  const now = sampleCreator.createdAt;
  return {
    drafts: { [draftId]: makeDraft(draftId, sampleContent(0), now) },
    publications: {
      "bind-classic-contact": {
        content: sampleContent(1),
        version: "creator-1",
        publishedAt: now,
        playerId: TENZ_PLAYER_ID,
      },
    },
    runs: {},
    lastCommands: {},
  };
}
function storageKey() {
  return (
    "wyp:sample-preview:v1:" + document.documentElement.dataset.samplePreview
  );
}
export function readState(): SampleState {
  const saved = localStorage.getItem(storageKey());
  return saved ? JSON.parse(saved) : initialState();
}
// All tabs on the same origin serialize read-modify-write commands.
export async function changeState<T>(
  action: (state: SampleState) => T,
): Promise<T> {
  const key = storageKey();
  return navigator.locks.request(key, () => {
    const state = readState(),
      result = action(state);
    localStorage.setItem(key, JSON.stringify(state));
    return result;
  });
}
export function summary(s: SessionSnapshot): SessionSummary {
  const {
    id,
    title,
    target,
    status,
    createdAt,
    updatedAt,
    endedAt,
    completedAt,
  } = s;
  return {
    id,
    title,
    target,
    status,
    createdAt,
    updatedAt,
    endedAt,
    completedAt,
    answeredCount: s.items.filter((i) => i.answer).length,
    totalCount: s.items.length,
  };
}
export function history(state: SampleState) {
  return Object.values(state.runs)
    .map((r) => summary(r.session))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function catalogue(state: SampleState, query = "") {
  const entries = Object.entries(state.publications)
    .sort(([, a], [, b]) => b.publishedAt.localeCompare(a.publishedAt))
    .map(([key, p]) => libraryEntry(key, p));
  const groups: PlayerGroup[] = [];
  for (const entry of entries) {
    if (!entry.player.displayName.toLowerCase().includes(query.toLowerCase()))
      continue;
    let group = groups.find((g) => g.player.id === entry.player.id);
    if (!group) {
      group = { player: entry.player, scenarioCount: 0, scenarios: [] };
      groups.push(group);
    }
    group.scenarioCount++;
    if (group.scenarios.length < 3) group.scenarios.push(entry);
  }
  return { entries, groups };
}
