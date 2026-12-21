"use client";

import { PlayerLink } from "./PlayerNavigation";
import { PlayerFilters } from "./PreviewLink";
import type { ReactNode } from "react";
import { libraryHref, playerHref, type Progress } from "@/contracts/progress";
import type { PlayerSummary } from "@/contracts/player";
import { ProgressFilter } from "./LibrarySectionNav";
import styles from "./LibraryView.module.css";

export function PlayerCollection({
  sample,
  player,
  counts,
  view,
  query,
  progress,
  children,
}: {
  sample?: boolean;
  player: PlayerSummary;
  counts: { scenarioCount: number; playlistCount: number };
  view: "scenarios" | "playlists";
  query: string;
  progress?: Progress;
  children: ReactNode;
}) {
  const library = libraryHref(
    view === "playlists" ? "/library/playlists" : "/library",
    query,
    progress,
  );
  return (
    <PlayerFilters.Provider value={{ query, progress }}>
      <main className={`product ${styles.library}`}>
        <header className={styles.player}>
          <PlayerLink back href={library}>
            <span aria-hidden="true">← </span>Back to Library
          </PlayerLink>
          <h1 tabIndex={-1}>{player.displayName}</h1>
        </header>
        <div className={styles.toolbar}>
          <nav className={styles.tabs} aria-label="Library views">
            <PlayerLink
              prefetch={false}
              href={playerHref(player.id, "scenarios", query, progress)}
              aria-current={view === "scenarios" ? "page" : undefined}
            >
              Scenarios ({counts.scenarioCount})
            </PlayerLink>
            {!sample && (
              <PlayerLink
                prefetch={false}
                href={playerHref(player.id, "playlists", query, progress)}
                aria-current={view === "playlists" ? "page" : undefined}
              >
                Playlists ({counts.playlistCount})
              </PlayerLink>
            )}
          </nav>
        </div>
        {progress && (
          <ProgressFilter
            player
            progress={progress}
            href={(value) => playerHref(player.id, view, query, value)}
          />
        )}
        <section
          aria-label={`${player.displayName} ${view}`}
          className={styles.results}
        >
          {children}
        </section>
      </main>
    </PlayerFilters.Provider>
  );
}
