"use client";
import Link from "next/link";
import { libraryHref, type Progress } from "@/contracts/progress";
import { useEffect, useRef, useState } from "react";
import type { LibraryPlaylistResponse } from "@/contracts/playlist";
import { listLibraryPlaylists } from "@/lib/client/playlist-api";
import { PlaylistCard } from "./PlaylistCard";
import styles from "./LibraryView.module.css";
import { CollectionRow } from "./CollectionRow";
export function PlaylistLibrary({
  initial,
  progress,
  query = "",
  untouched,
  playerId,
}: {
  initial: LibraryPlaylistResponse;
  progress?: Progress;
  query?: string;
  untouched?: boolean;
  playerId?: string;
}) {
  const [list, setList] = useState(initial),
    [pending, setPending] = useState(false),
    [error, setError] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  async function loadMore() {
    if (request.current || !list.nextCursor) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError(false);
    try {
      const next = await listLibraryPlaylists(
        { query, playerId, cursor: list.nextCursor, untouched, progress },
        controller.signal,
      );
      if (!controller.signal.aborted)
        setList((previous) => ({
          playlists: [
            ...new Map(
              [...previous.playlists, ...next.playlists].map((item) => [
                item.id,
                item,
              ]),
            ).values(),
          ],
          nextCursor: next.nextCursor,
        }));
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (request.current === controller) {
        request.current = null;
        if (!controller.signal.aborted) setPending(false);
      }
    }
  }
  const cards = list.playlists.map((playlist) => (
    <PlaylistCard
      key={playlist.id}
      playlist={playlist}
      headingLevel={playerId ? 2 : 3}
      prefetch={playerId ? undefined : false}
    />
  ));
  if (!playerId && cards.length) {
    return (
      <CollectionRow
        title="Playlists"
        kind="playlist"
        status={`${cards.length} ${cards.length === 1 ? "playlist" : "playlists"} loaded`}
        loadMore={list.nextCursor ? loadMore : undefined}
        pending={pending}
        error={error}
      >
        {cards}
      </CollectionRow>
    );
  }
  return (
    <div className={styles.results}>
      <span role="status" className="sr-only">
        {pending ? "Loading playlists…" : `${cards.length} playlists loaded`}
      </span>
      {playerId && (
        <p className="quiet-note">
          Every playlist plays its full sequence, including all featured
          players.
        </p>
      )}
      {playerId && !cards.length && (
        <section className={styles.empty} role="status">
          <h2>
            {progress && progress !== "all"
              ? "No matching playlists."
              : "No published playlists for this player yet."}
          </h2>
        </section>
      )}
      {!playerId &&
        !list.playlists.length &&
        (progress && progress !== "all" ? (
          <section className="surface-card creator-empty" role="status">
            <h2>No matching playlists.</h2>
            <Link
              className="text-button"
              href={libraryHref("/library/playlists", query)}
              scroll={false}
            >
              Clear filter
            </Link>
          </section>
        ) : (
          <section className="surface-card creator-empty">
            <h2>
              {query ? "No matching playlists." : "No playlists available yet."}
            </h2>
            <p>
              {query
                ? "Try another player name or clear your search."
                : "Published collections featuring this selection will appear here."}
            </p>
          </section>
        ))}
      <div className={styles.playlistGrid}>{cards}</div>
      {error && (
        <p role="alert" className="field-error">
          More playlists couldn’t load. Your current results are still here.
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
              ? "Retry loading playlists"
              : "Load more playlists"}
        </button>
      )}
    </div>
  );
}
