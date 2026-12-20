import { TENZ_PLAYER_ID, type PlayerGroup } from "@/contracts/player";
import type { CreatorScenarioSnapshot } from "@/contracts/creator";
import type { SessionSnapshot, SessionSummary } from "@/contracts/session";
import {
  libraryEntry,
  makeDraft,
  playable,
  sampleContent,
  type Publication,
} from "./scenarios";
import type { HistoryScenario } from "@/contracts/history";
import { sampleCreator } from "./account";

export const draftId = "10dbd283-5096-42dc-ae5e-e4db63aeda2e";
export type SampleState = {
  drafts: Record<string, CreatorScenarioSnapshot>;
  publications: Record<string, Publication>;
  runs: Record<
    string,
    { session: SessionSnapshot; publication: Publication; accessedAt?: string }
  >;
  lastCommands: Record<string, { requestId: string; result: unknown }>;
};
export function initialState(): SampleState {
  const now = sampleCreator.createdAt;
  const scenarioId = "bind-classic-contact";
  const publication = {
    content: sampleContent(1),
    version: "creator-1",
    publishedAt: now,
    playerId: TENZ_PLAYER_ID,
  };
  const { challenge, feedbackByOption } = playable(
    scenarioId,
    publication.version,
    publication.content,
  );
  const sessionId = "1c100000-0000-4000-8000-000000000001";
  const session: SessionSnapshot = {
    id: sessionId,
    target: { kind: "scenario", scenarioId },
    title: challenge.title,
    phase: "completed",
    status: "completed",
    revision: 2,
    currentIndex: null,
    createdAt: now,
    updatedAt: now,
    completedAt: now,
    endedAt: null,
    items: [
      {
        id: "1c100000-0000-4000-8000-000000000002",
        position: 0,
        challenge,
        answer: {
          id: "1c100000-0000-4000-8000-000000000003",
          answeredAt: now,
          result: feedbackByOption[challenge.options[0].id],
        },
      },
    ],
  };
  return {
    drafts: { [draftId]: makeDraft(draftId, sampleContent(0), now) },
    publications: { [scenarioId]: publication },
    runs: { [sessionId]: { session, publication } },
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
function lastActivity({
  session,
  accessedAt,
}: Pick<SampleState["runs"][string], "session" | "accessedAt">) {
  return accessedAt && accessedAt > session.updatedAt
    ? accessedAt
    : session.updatedAt;
}
export function history(state: SampleState) {
  return Object.values(state.runs)
    .sort((a, b) => lastActivity(b).localeCompare(lastActivity(a)))
    .map((r) => summary(r.session));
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

export function sampleScenarioHistory(state: SampleState) {
  const scenarios = new Map<string, HistoryScenario>();
  for (const { session, accessedAt, publication } of Object.values(
    state.runs,
  ).sort(
    (a, b) =>
      b.session.createdAt.localeCompare(a.session.createdAt) ||
      b.session.id.localeCompare(a.session.id),
  )) {
    const item = session.items[0];
    if (
      session.target.kind !== "scenario" ||
      scenarios.has(item.challenge.id) ||
      (!item.answer && session.phase !== "setup")
    )
      continue;
    const { id, title, topic, context, source } = item.challenge;
    scenarios.set(id, {
      scenarioId: id,
      editorialOrigin: "creator",
      provenance: publication.content.analysis.author,
      title,
      topic,
      context,
      players: [source?.player, source?.agent, source?.map]
        .filter(Boolean)
        .join(" · "),
      sessionId: session.id,
      accessedAt: lastActivity({ session, accessedAt }),
      completed: !!item.answer,
      active:
        session.status === "in_progress"
          ? { id: session.id, revision: session.revision }
          : null,
      replayAvailable: !!state.publications[id],
    });
  }
  return {
    runs: [],
    hasSessions: Object.keys(state.runs).length > 0,
    scenarios: [...scenarios.values()].sort(
      (a, b) =>
        b.accessedAt.localeCompare(a.accessedAt) ||
        a.scenarioId.localeCompare(b.scenarioId),
    ),
  };
}
