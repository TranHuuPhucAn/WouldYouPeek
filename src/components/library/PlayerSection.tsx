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
      itemName={`${player.displayName} scenario`}
      loadMore={list.nextCursor && !pending && !error ? loadMore : undefined}
      feedback={
        <>
          <p role="status" className={pending ? "quiet-note" : "sr-only"}>
            {pending
              ? "Loading more scenarios…"
              : `${list.scenarios.length} of ${scenarioCount} scenarios loaded for ${player.displayName}`}
          </p>
          {error && (
            <div role="alert">
              <p className="field-error">More scenarios couldn’t load.</p>
              <button
                type="button"
                className="secondary-action"
                onClick={loadMore}
              >
                Retry loading scenarios
              </button>
            </div>
          )}
        </>
      }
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
