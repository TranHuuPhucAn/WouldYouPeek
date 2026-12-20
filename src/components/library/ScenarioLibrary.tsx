"use client";
import { useEffect, useRef, useState } from "react";
import type { Progress } from "@/contracts/progress";
import Link from "next/link";
import type { LibraryListResponse } from "@/contracts/library";
import { listLibraryScenarios } from "@/lib/client/library-api";
import styles from "./LibraryView.module.css";
import { PortraitScenarioCard } from "./ScenarioCard";
export function useScenarioPage(
  initial: LibraryListResponse,
  playerId?: string,
  progress?: Progress,
  query?: string,
) {
  const [list, setList] = useState(initial),
    [pending, setPending] = useState(false),
    [error, setError] = useState(false);
  const request = useRef<AbortController | null>(null),
    valid = useRef(true);
  useEffect(() => {
    valid.current = true;
    return () => {
      valid.current = false;
      request.current?.abort();
    };
  }, []);
  async function loadMore() {
    if (request.current || !list.nextCursor || !valid.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError(false);
    try {
      const next = await listLibraryScenarios(
        {
          cursor: list.nextCursor,
          playerId,
          progress,
          query: progress ? query : undefined,
        },
        controller.signal,
      );
      if (!controller.signal.aborted && valid.current) {
        setList((previous) => ({
          scenarios: [
            ...new Map(
              [...previous.scenarios, ...next.scenarios].map((item) => [
                item.id,
                item,
              ]),
            ).values(),
          ],
          nextCursor: next.nextCursor,
        }));
      }
    } catch {
      if (!controller.signal.aborted && valid.current) {
        setError(true);
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        setPending(false);
      }
    }
  }
  return { list, pending, error, loadMore };
}

export function ScenarioLibrary({
  initial,
  playerId,
  progress,
}: {
  initial: LibraryListResponse;
  playerId?: string;
  progress?: Progress;
}) {
  const { list, pending, error, loadMore } = useScenarioPage(
    initial,
    playerId,
    progress,
  );
  return (
    <>
      {!list.scenarios.length && (
        <section className={styles.empty} role="status">
          <h2>
            {progress && progress !== "all"
              ? "No matching scenarios."
              : "No published scenarios for this player yet."}
          </h2>
          {!playerId && (
            <>
              <Link href="/library" className="text-button">
                Browse all players →
              </Link>
            </>
          )}
        </section>
      )}
      <div className={styles.scenarioGrid}>
        {list.scenarios.map((item) => (
          <PortraitScenarioCard key={item.id} scenario={item} />
        ))}
      </div>
      <span role="status" className="sr-only">
        {pending
          ? "Loading scenarios…"
          : `${list.scenarios.length} scenarios loaded`}
      </span>
      {error && (
        <p role="alert" className="field-error">
          More scenarios couldn’t load. Try again.
        </p>
      )}
      {list.nextCursor && (
        <button
          className="secondary-action"
          onClick={() => void loadMore()}
          disabled={pending}
        >
          {pending
            ? "Loading…"
            : error
              ? "Retry loading scenarios"
              : "Load more scenarios"}
        </button>
      )}
    </>
  );
}
