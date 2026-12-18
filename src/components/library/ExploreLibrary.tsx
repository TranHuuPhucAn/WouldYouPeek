"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { PlayerListResponse } from "@/contracts/player";
import { listLibraryPlayers } from "@/lib/client/library-api";
import styles from "./LibraryView.module.css";
import { PlayerSection } from "./PlayerSection";

export function ExploreLibrary({
  initialPlayers,
  query = "",
}: {
  initialPlayers: PlayerListResponse;
  query?: string;
}) {
  const [list, setList] = useState(initialPlayers);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  async function loadMore() {
    if (request.current || !list.nextCursor) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError(false);
    try {
      const next = await listLibraryPlayers(
        { query, cursor: list.nextCursor, rows: true },
        controller.signal,
      );
      if (!controller.signal.aborted)
        setList((previous) => ({
          players: [
            ...new Map(
              [...previous.players, ...next.players].map((group) => [
                group.player.id,
                group,
              ]),
            ).values(),
          ],
          nextCursor: next.nextCursor,
        }));
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (request.current === controller && !controller.signal.aborted) {
        request.current = null;
        setPending(false);
      }
    }
  }
  return (
    <section className={styles.groups} aria-label="Explore">
      {!list.players.length && (
        <section className="surface-card creator-empty">
          <h2>{query ? "No players found." : "No scenarios available yet."}</h2>
          <p>
            {query
              ? "Try another player name or browse all players."
              : "Published scenarios will appear here when they are ready."}
          </p>
          {query && (
            <Link className="text-button" href="/library">
              Browse all players →
            </Link>
          )}
        </section>
      )}
      {list.players.map((group) => (
        <PlayerSection key={group.player.id} group={group} />
      ))}
      <span role="status" className="sr-only">
        {pending
          ? "Loading more players…"
          : `${list.players.length} players shown`}
      </span>
      {error && (
        <p className="field-error" role="alert">
          More players couldn’t load. Your current results are still here.
        </p>
      )}
      {list.nextCursor && (
        <button
          className="secondary-action"
          disabled={pending}
          onClick={() => void loadMore()}
        >
          {pending
            ? "Loading…"
            : error
              ? "Retry loading players"
              : "Load more players"}
        </button>
      )}
    </section>
  );
}
