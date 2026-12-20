import { PreviewCollection } from "@/components/library/PreviewCollection";
import { libraryHref, type Progress } from "@/contracts/progress";
import Link from "next/link";
import type { ReactNode } from "react";
import { PageHero } from "@/components/PageHero";
import { ContinueSessionCard } from "@/components/sessions/ContinueSessionCard";
import type { SessionSummary } from "@/contracts/session";
import { PlayerNavigation } from "./PlayerNavigation";
import { LibraryToolbar } from "./LibrarySectionNav";
import styles from "./LibraryView.module.css";

export function LibraryView({
  view,
  query,
  progress,
  saved,
  children,
}: {
  view: "scenarios" | "playlists";
  query: string;
  progress?: Progress;
  saved: PromiseSettledResult<SessionSummary | null>;
  children: ReactNode;
}) {
  const action = view === "scenarios" ? "/library" : "/library/playlists";
  return (
    <PreviewCollection>
      <PlayerNavigation
        origin={libraryHref(action, query, progress)}
        query={query}
        progress={progress}
      >
        <main className={`product ${styles.library}`}>
          <PageHero
            title="Library"
            description="Find scenarios and playlists by player."
            entranceKey="/library"
          />
          <LibraryToolbar
            key={`toolbar-${query}`}
            view={view}
            query={query}
            progress={progress}
            action={action}
          />
          {saved.status === "fulfilled" ? (
            saved.value && <ContinueSessionCard session={saved.value} />
          ) : (
            <p role="status" aria-label="Saved session">
              Your saved session couldn’t load.{" "}
              <Link href="/history">View history</Link> or{" "}
              <a href={libraryHref(action, query, progress)}>try again</a>.
            </p>
          )}
          {children}
        </main>
      </PlayerNavigation>
    </PreviewCollection>
  );
}
