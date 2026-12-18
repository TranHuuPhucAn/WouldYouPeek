"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { PlayerListResponse } from "@/contracts/player";
import { listLibraryPlayers } from "@/lib/client/library-api";
import type { LibraryPlaylistResponse } from "@/contracts/playlist";
import { PlaylistLibrary } from "./PlaylistLibrary";
import { PlayerSection } from "./PlayerSection";

export function ExploreLibrary({
  initialPlayers,
  untouched = false,
  unavailable,
  playlists,
  query = "",
}: {
  initialPlayers: PlayerListResponse;
  untouched?: boolean;
  unavailable?: "Scenarios" | "Playlists";
  playlists?: LibraryPlaylistResponse;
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
        { query, cursor: list.nextCursor, untouched },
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
    <section className="player-library" aria-labelledby="explore-heading">
      <h2 id="explore-heading" className="library-filter-heading">
        Explore
      </h2>
      <form action="/library" className="library-search" role="search">
        <label htmlFor="player-search">Search players</label>
        <div>
          <input
            id="player-search"
            type="search"
            name="query"
            defaultValue={query}
            maxLength={200}
            placeholder="Search player names"
          />
          <button className="button button-secondary" type="submit">
            Search
          </button>
          {query && (
            <Link className="text-button" href="/library">
              Clear search
            </Link>
          )}
        </div>
      </form>
      {unavailable && (
        <p className="field-error" role="alert">
          {unavailable} couldn’t load.{" "}
          <a
            href={
              query ? `/library?query=${encodeURIComponent(query)}` : "/library"
            }
          >
            Try again
          </a>
        </p>
      )}
      {playlists && playlists.playlists.length > 0 && (
        <PlaylistLibrary
          initial={playlists}
          query={query}
          untouched={untouched}
          explore
        />
      )}
      {!unavailable && !list.players.length && !playlists?.playlists.length && (
        <section className="surface-card creator-empty">
          <h3>
            {untouched
              ? "No untouched scenarios or playlists found."
              : query
                ? "No players found."
                : "No scenarios or playlists available yet."}
          </h3>
          {(query || !untouched) && (
            <p>
              {query
                ? "Try another player name or browse all players."
                : "Published scenarios and playlists will appear here when they are ready."}
            </p>
          )}
          {query && (
            <Link className="text-button" href="/library">
              Browse all players →
            </Link>
          )}
        </section>
      )}
      {list.players.map((group) => (
        <PlayerSection
          key={group.player.id}
          group={group}
          untouched={untouched}
        />
      ))}
      {error && (
        <p className="field-error" role="alert">
          More players couldn’t load. Your current results are still here.
        </p>
      )}
      {list.nextCursor && (
        <button
          className="button button-secondary"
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
