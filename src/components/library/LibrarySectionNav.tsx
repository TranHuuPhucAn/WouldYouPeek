"use client";
import { useState } from "react";
import {
  progressLabels,
  libraryHref,
  type Progress,
} from "@/contracts/progress";
import Link from "next/link";
import { PlayerLink } from "./PlayerNavigation";
import styles from "./LibraryView.module.css";

type View = "scenarios" | "playlists";

export function LibraryToolbar({
  progress,
  view,
  query,
  action,
}: {
  progress?: Progress;
  view: View;
  query: string;
  action: string;
}) {
  const [search, setSearch] = useState(query);
  return (
    <>
      {" "}
      <div className={styles.toolbar}>
        <LibrarySectionNav
          view={view}
          progress={progress}
          query={search.trim()}
        />
        <form action={action} className={styles.search} role="search">
          {progress && progress !== "all" && (
            <input type="hidden" name="progress" value={progress} />
          )}
          <input
            aria-label="Search players"
            type="search"
            name="query"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            maxLength={200}
            placeholder="Search players"
          />
          <button className="secondary-action" type="submit">
            Search
          </button>
          {query && (
            <Link href={libraryHref(action, "", progress)}>Clear search</Link>
          )}
        </form>
      </div>
      {progress && (
        <ProgressFilter
          progress={progress}
          href={(value) => libraryHref(action, search.trim(), value)}
        />
      )}
    </>
  );
}

export function LibrarySectionNav({
  progress,
  view,
  playerId,
  query,
}: {
  progress?: Progress;
  view: View;
  playerId?: string;
  query?: string;
}) {
  const base = playerId ? `/library/players/${playerId}` : "/library";
  const search = libraryHref("", query ?? "", progress);
  return (
    <nav
      className={playerId ? "section-nav" : styles.tabs}
      aria-label="Library views"
    >
      <Link
        href={base + search}
        prefetch={false}
        aria-current={view === "scenarios" ? "page" : undefined}
      >
        Scenarios
      </Link>
      <Link
        href={
          playerId ? `${base}?view=playlists` : "/library/playlists" + search
        }
        prefetch={false}
        aria-current={view === "playlists" ? "page" : undefined}
      >
        Playlists
      </Link>
    </nav>
  );
}

export function ProgressFilter({
  progress,
  href,
  player,
}: {
  player?: boolean;
  progress: Progress;
  href: (value: Progress) => string;
}) {
  const FilterLink = player ? PlayerLink : Link;
  return (
    <nav className={styles.progress} aria-label="Progress">
      {(Object.keys(progressLabels) as Progress[]).map((value) => (
        <FilterLink
          key={value}
          href={href(value)}
          prefetch={false}
          scroll={false}
          aria-current={value === progress ? "page" : undefined}
        >
          {progressLabels[value]}
        </FilterLink>
      ))}
    </nav>
  );
}
