import Link from "next/link";
import type { ReactNode } from "react";
import { PageHero } from "@/components/PageHero";
import { ContinueSessionCard } from "@/components/sessions/ContinueSessionCard";
import type { SessionSummary } from "@/contracts/session";
import { LibrarySectionNav } from "./LibrarySectionNav";
import styles from "./LibraryView.module.css";

export function LibraryView({
  view,
  query,
  saved,
  children,
}: {
  view: "scenarios" | "playlists";
  query: string;
  saved: PromiseSettledResult<SessionSummary | null>;
  children: ReactNode;
}) {
  const action = view === "scenarios" ? "/library" : "/library/playlists";
  return (
    <main className={`product ${styles.library}`}>
      <PageHero
        title="Library"
        description="Find scenarios and playlists by player."
        entranceKey="/library"
      />
      <div className={styles.toolbar}>
        <LibrarySectionNav view={view} query={query} />
        <form
          key={query}
          action={action}
          className={styles.search}
          role="search"
        >
          <input
            aria-label="Search players"
            type="search"
            name="query"
            defaultValue={query}
            maxLength={200}
            placeholder="Search players"
          />
          <button className="secondary-action" type="submit">
            Search
          </button>
          {query && <Link href={action}>Clear search</Link>}
        </form>
      </div>
      {saved.status === "fulfilled" ? (
        saved.value && (
          <ContinueSessionCard variant="library" session={saved.value} />
        )
      ) : (
        <p role="status">
          Your saved session couldn’t load.{" "}
          <Link href="/history">View history</Link> or{" "}
          <a
            href={
              query ? `${action}?query=${encodeURIComponent(query)}` : action
            }
          >
            try again
          </a>
          .
        </p>
      )}
      {children}
    </main>
  );
}
