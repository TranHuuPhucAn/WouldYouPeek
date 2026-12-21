"use client";
import { usePlaylistReplay } from "./usePlaylistReplay";
import { ReplayScenario } from "@/components/challenge/ReplayScenario";
import type { ReplayCardItem } from "@/contracts/library";
import { PlaylistCard } from "./PlaylistCard";
import { ScenarioCard } from "./ScenarioCard";

export function ReplayItems({
  items,
  viewerId,
}: {
  items: ReplayCardItem[];
  viewerId: string;
}) {
  const { pending, actionFor } = usePlaylistReplay(viewerId);
  return (
    <section className="player-library" aria-labelledby="replay-heading">
      <h2 id="replay-heading" className="library-filter-heading">
        Replay a Scenario
      </h2>
      <div className="library-grid">
        {items.map((item) => {
          if (item.kind === "scenario")
            return (
              <ScenarioCard
                key={`scenario:${item.scenario.id}`}
                scenario={item.scenario}
                sharedCard
                navigationPending={pending}
              >
                {item.active && (
                  <ReplayScenario
                    key={item.active.revision}
                    sessionId={item.active.id}
                    scenarioId={item.scenario.id}
                    title={item.scenario.title}
                    viewerId={viewerId}
                    revision={item.active.revision}
                    disabled={pending}
                  />
                )}
              </ScenarioCard>
            );
          const { playlist } = item;
          return (
            <PlaylistCard
              key={`playlist:${playlist.id}`}
              playlist={playlist}
              headingLevel={3}
              libraryAction={actionFor(playlist.id)}
            />
          );
        })}
      </div>
    </section>
  );
}
