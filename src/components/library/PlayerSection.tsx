import Link from "next/link";
import type { PlayerGroup } from "@/contracts/player";
import { LinkArrow } from "@/components/navigation/LinkArrow";
import { CollectionRow } from "./CollectionRow";
import { PortraitScenarioCard } from "./ScenarioCard";
import { useScenarioPage } from "./ScenarioLibrary";

export function PlayerSection({ group }: { group: PlayerGroup }) {
  const { player, scenarioCount, scenarios, nextCursor } = group;
  const { list, pending, error, loadMore } = useScenarioPage(
    { scenarios, nextCursor: nextCursor ?? null },
    player.id,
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
        <Link
          href={`/library/players/${player.id}`}
          aria-label={`View all ${player.displayName} scenarios →`}
        >
          View all <LinkArrow diagonal />
        </Link>
      }
    >
      {list.scenarios.map((item) => (
        <PortraitScenarioCard key={item.id} scenario={item} />
      ))}
    </CollectionRow>
  );
}
