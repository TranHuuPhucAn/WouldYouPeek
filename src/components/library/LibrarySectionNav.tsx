"use client";
import { useState } from "react";
import Link from "next/link";
import styles from "./LibraryView.module.css";

type View = "scenarios" | "playlists";

export function LibraryToolbar({
  view,
  query,
  action,
}: {
  view: View;
  query: string;
  action: string;
}) {
  const [search, setSearch] = useState(query);
  return (
    <div className={styles.toolbar}>
      <LibrarySectionNav view={view} query={search.trim()} />
      <form action={action} className={styles.search} role="search">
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
        {query && <Link href={action}>Clear search</Link>}
      </form>
    </div>
  );
}

export function LibrarySectionNav({
  view,
  playerId,
  query,
}: {
  view: View;
  playerId?: string;
  query?: string;
}) {
  const base = playerId ? `/library/players/${playerId}` : "/library";
  const search = query ? `?query=${encodeURIComponent(query)}` : "";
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
