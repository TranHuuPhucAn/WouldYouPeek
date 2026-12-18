import { useLayoutEffect, useRef, useState } from "react";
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
  const [retryIndex, setRetryIndex] = useState<number | null>(null);
  const retry = useRef<HTMLButtonElement>(null);
  const firstNewCard = useRef<HTMLAnchorElement>(null);
  useLayoutEffect(() => {
    if (retryIndex === null || pending) return;
    // Let users move away while the request is in flight.
    if (!error && document.activeElement === retry.current)
      firstNewCard.current?.focus();
    setRetryIndex(null);
  }, [retryIndex, pending, error]);
  return (
    <CollectionRow
      title={player.displayName}
      count={`${scenarioCount} ${scenarioCount === 1 ? "scenario" : "scenarios"}`}
      itemName={`${player.displayName} scenario`}
      hasMore={!!list.nextCursor}
      loadMore={list.nextCursor && !pending && !error ? loadMore : undefined}
      feedback={
        <>
          <p role="status" className={pending ? "quiet-note" : "sr-only"}>
            {pending
              ? "Loading more scenarios…"
              : `${list.scenarios.length} of ${scenarioCount} scenarios loaded for ${player.displayName}`}
          </p>
          {(error || retryIndex !== null) && (
            <div>
              {error && (
                <p role="alert" className="field-error">
                  More scenarios couldn’t load.
                </p>
              )}
              <button
                type="button"
                className="secondary-action"
                ref={retry}
                aria-disabled={pending}
                onClick={() => {
                  if (pending) return;
                  setRetryIndex(list.scenarios.length);
                  void loadMore();
                }}
              >
                {pending ? "Retrying…" : "Retry loading scenarios"}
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
      {list.scenarios.map((item, index) => (
        <PortraitScenarioCard
          ref={
            retryIndex !== null &&
            index === Math.min(retryIndex, list.scenarios.length - 1)
              ? firstNewCard
              : undefined
          }
          key={item.id}
          scenario={item}
        />
      ))}
    </CollectionRow>
  );
}
