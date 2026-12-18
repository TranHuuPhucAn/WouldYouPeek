import Link from "next/link";
import styles from "./LibraryView.module.css";
export function LibrarySectionNav({
  view,
  playerId,
  query,
}: {
  view: "scenarios" | "playlists";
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
        aria-current={view === "scenarios" ? "page" : undefined}
      >
        Scenarios
      </Link>
      <Link
        href={
          playerId ? `${base}?view=playlists` : "/library/playlists" + search
        }
        aria-current={view === "playlists" ? "page" : undefined}
      >
        Playlists
      </Link>
    </nav>
  );
}
