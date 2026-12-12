import Link from "next/link";
import type { PlayerGroup } from "@/contracts/player";
import { ScenarioLibrary } from "./ScenarioLibrary";

export function PlayerSection({
  group,
  untouched,
}: {
  group: PlayerGroup;
  untouched?: boolean;
}) {
  return (
    <section
      className="player-section"
      aria-labelledby={`player-${group.player.id}`}
    >
      <div className="player-section-heading">
        <div>
          <h2 id={`player-${group.player.id}`}>{group.player.displayName}</h2>
          <p>
            {group.scenarioCount}{" "}
            {group.scenarioCount === 1 ? "scenario" : "scenarios"}
          </p>
        </div>
        <Link
          className="text-button"
          href={`/library/players/${group.player.id}`}
        >
          View all {group.player.displayName} scenarios →
        </Link>
      </div>
      <ScenarioLibrary
        untouched={untouched}
        exploreCard
        playerId={group.player.id}
        initial={{ scenarios: group.scenarios, nextCursor: null }}
        partialPreview={group.scenarioCount > group.scenarios.length}
      />
    </section>
  );
}
