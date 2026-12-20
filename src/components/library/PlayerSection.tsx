import { playerHref, type Progress } from "@/contracts/progress";
import { PlayerLink } from "./PlayerNavigation";
import type { PlayerGroup } from "@/contracts/player";
import { LinkArrow } from "@/components/navigation/LinkArrow";
import { CollectionRow } from "./CollectionRow";
import { PortraitScenarioCard } from "./ScenarioCard";
import { useScenarioPage } from "./ScenarioLibrary";

export function PlayerSection({
  group,
  progress,
  query,
}: {
  group: PlayerGroup;
  progress?: Progress;
  query?: string;
}) {
  const { player, scenarioCount, scenarios, nextCursor } = group;
  const { list, pending, error, loadMore } = useScenarioPage(
    { scenarios, nextCursor: nextCursor ?? null },
    player.id,
    progress,
    query,
  );
  return (
    <CollectionRow
      title={player.displayName}
      count={`${scenarioCount} ${scenarioCount === 1 ? "scenario" : "scenarios"}`}
      kind="scenario"
      loadMore={list.nextCursor ? loadMore : undefined}
      pending={pending}
      error={error}
      status={`${list.scenarios.length} of ${scenarioCount} scenarios loaded for ${player.displayName}`}
      action={
        <PlayerLink
          href={playerHref(player.id, "scenarios", query, progress)}
          aria-label={`View all ${player.displayName} scenarios →`}
        >
          View all <LinkArrow diagonal />
        </PlayerLink>
      }
    >
      {list.scenarios.map((item) => (
        <PortraitScenarioCard key={item.id} scenario={item} />
      ))}
    </CollectionRow>
  );
}
