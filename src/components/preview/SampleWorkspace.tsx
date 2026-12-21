"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CreatorDashboard } from "@/components/creator/CreatorDashboard";
import { ScenarioEditor } from "@/components/creator/ScenarioEditor";
import { CreatorReview } from "@/components/creator/CreatorReview";
import { SessionHistory } from "@/components/sessions/SessionHistory";
import { ContinueSessionCard } from "@/components/sessions/ContinueSessionCard";
import { ChallengePlayer } from "@/components/challenge/ChallengePlayer";
import { ExploreLibrary } from "@/components/library/ExploreLibrary";
import { PlayerCollection } from "@/components/library/PlayerCollection";
import { PlayerUnavailable } from "@/components/library/PlayerNavigation";
import { ScenarioLibrary } from "@/components/library/ScenarioLibrary";
import { LibraryScenarioDetail } from "@/components/library/LibraryScenarioDetail";
import { HomePageView } from "@/components/home/HomePageView";
import {
  PREFERRED_HOME_SCENARIO_ID,
  homeMoments,
  homePlayers,
  toHomeScenarioCard,
} from "@/lib/home/catalogue";
import { sampleCreator as viewer } from "@/lib/sample-preview/account";
import { creatorList, reviewPreview } from "@/lib/sample-preview/commands";
import { libraryEntry } from "@/lib/sample-preview/scenarios";
import {
  catalogue,
  changeState,
  history,
  readState,
  sampleScenarioHistory,
  type SampleState,
} from "@/lib/sample-preview/store";

type View =
  | "home"
  | "creator"
  | "editor"
  | "review"
  | "library"
  | "player"
  | "scenario"
  | "session"
  | "history"
  | "resume";
export default function SampleWorkspace(props: {
  reviewScenarioId?: string;
  view: View;
  id?: string;
  query?: string;
}) {
  const [state, setState] = useState<SampleState | null>(null);
  useEffect(() => {
    const load = () => setState(readState());
    if (props.view === "session" && props.id) {
      const id = props.id;
      void changeState((saved) => {
        if (Object.hasOwn(saved.runs, id))
          saved.runs[id].accessedAt = new Date().toISOString();
      }).catch(load);
    }
    load();
    window.addEventListener("pageshow", load);
    return () => window.removeEventListener("pageshow", load);
  }, [props.view, props.id, props.query]);
  if (!state) return <p role="status">Loading sample data…</p>;
  return (
    <SampleContent key={props.id ?? props.view} state={state} {...props} />
  );
}
function Resume({ href }: { href: string }) {
  const router = useRouter();
  useEffect(() => router.replace(href), [href, router]);
  return <Link href={href}>Continue →</Link>;
}
function SampleContent({
  reviewScenarioId,
  state,
  view,
  id = "",
  query = "",
}: {
  state: SampleState;
  reviewScenarioId?: string;
  view: View;
  id?: string;
  query?: string;
}) {
  const sessions = history(state),
    active = sessions.find((s) => s.status === "in_progress");
  const draft = Object.hasOwn(state.drafts, id) ? state.drafts[id] : null;
  switch (view) {
    case "creator":
      return <CreatorDashboard initial={creatorList(state)} />;
    case "editor":
      if (draft) return <ScenarioEditor initial={draft} viewerId={viewer.id} />;
      break;
    case "review":
      if (draft)
        return (
          <CreatorReview
            initial={draft}
            initialPreview={
              draft.readiness.canReview ? reviewPreview(draft) : null
            }
            viewerId={viewer.id}
          />
        );
      break;
    case "history":
      return (
        <SessionHistory
          viewerId={viewer.id}
          {...sampleScenarioHistory(state)}
        />
      );
    case "resume":
      return <Resume href={active ? `/play/${active.id}` : "/library"} />;
    case "session":
      if (Object.hasOwn(state.runs, id))
        return (
          <ChallengePlayer
            key={reviewScenarioId}
            reviewScenarioId={reviewScenarioId}
            initialSession={state.runs[id].session}
            viewer={viewer}
          />
        );
      break;
    case "scenario":
      return (
        <LibraryScenarioDetail
          scenario={
            Object.hasOwn(state.publications, id)
              ? libraryEntry(id, state.publications[id])
              : null
          }
          saved={sampleScenarioHistory(state).scenarios.find(
            (item) => item.scenarioId === id,
          )}
          viewer={viewer}
        />
      );
    default: {
      const { entries, groups } = catalogue(
        state,
        view === "player" ? "" : query,
      );
      if (view === "library")
        return (
          <>
            {active && <ContinueSessionCard session={active} />}
            <ExploreLibrary
              key={query}
              query={query}
              initialPlayers={{
                players: groups
                  .sort((a, b) =>
                    a.player.displayName.localeCompare(b.player.displayName),
                  )
                  .map((group) => ({
                    ...group,
                    scenarios: entries.filter(
                      (entry) => entry.player.id === group.player.id,
                    ),
                  })),
                nextCursor: null,
              }}
            />
          </>
        );
      if (view === "player") {
        const group = groups.find((g) => g.player.id === id);
        if (group)
          return (
            <PlayerCollection
              player={group.player}
              view="scenarios"
              query={query}
              counts={{ scenarioCount: group.scenarioCount, playlistCount: 0 }}
              sample
            >
              <ScenarioLibrary
                playerId={id}
                initial={{
                  scenarios: entries.filter((s) => s.player.id === id),
                  nextCursor: null,
                }}
              />
            </PlayerCollection>
          );
        return <PlayerUnavailable />;
      }
      const featured =
        entries.find((entry) => entry.id === PREFERRED_HOME_SCENARIO_ID) ??
        entries[0];
      return (
        <HomePageView
          viewer={viewer}
          data={{
            featured: {
              status: "ready",
              data: featured ? toHomeScenarioCard(featured) : null,
            },
            moments: {
              status: "ready",
              data: homeMoments(entries, featured?.id),
            },
            players: { status: "ready", data: homePlayers(groups) },
            playlists: { status: "ready", data: [] },
            resume: { status: "ready", data: active ?? null },
          }}
        />
      );
    }
  }
  return (
    <section className="surface-card">
      <h1>This sample is unavailable.</h1>
      <Link href="/library">Open Library</Link>
    </section>
  );
}
