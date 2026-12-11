import { createHash } from "node:crypto";
import { isSamplePreview } from "@/lib/sample-preview/mode";
import { SampleView } from "@/components/preview/SampleView";
import { getPublicPageMetadata } from "@/server/metadata";
export function generateMetadata() {
  return getPublicPageMetadata({ title: "Scenario library", path: "/library" });
}
import Link from "next/link";
import { LibrarySectionNav } from "@/components/library/LibrarySectionNav";
import { getCurrentAccount } from "@/server/auth/guards";
import { listPublishedPlaylists } from "@/server/playlists/service";
import { getPlayers } from "@/server/players/service";
import { getActiveSessionSummary } from "@/server/training/service";
import { ExploreLibrary } from "@/components/library/ExploreLibrary";
import { ContinueSessionCard } from "@/components/sessions/ContinueSessionCard";

import { ReplayItems } from "@/components/library/ReplayItems";
import {
  getActivePlaylistScenarios,
  getReplayItems,
} from "@/server/library/service";

export default async function LibraryPage({
  searchParams,
}: {
  searchParams: Promise<{ query?: string | string[] }>;
}) {
  const params = await searchParams;
  const query = typeof params.query === "string" ? params.query.trim() : "";
  const retryHref = query
    ? `/library?query=${encodeURIComponent(query)}`
    : "/library";
  const sample = isSamplePreview();
  const viewer = sample ? null : await getCurrentAccount();
  const untouched = viewer?.emailVerified === true;
  const [players, playlists, saved, replay, currentScenarios] =
    await Promise.allSettled([
      sample
        ? { players: [], nextCursor: null }
        : getPlayers({ query, untouched }),
      sample
        ? { playlists: [], nextCursor: null }
        : listPublishedPlaylists({ query, untouched }),
      viewer?.emailVerified ? getActiveSessionSummary() : Promise.resolve(null),
      viewer?.emailVerified ? getReplayItems() : [],
      viewer?.emailVerified ? getActivePlaylistScenarios() : [],
    ]);
  return (
    <main className="page-shell">
      <div className="page-heading">
        <span className="eyebrow">THE SCENARIO LIBRARY</span>
        <h1>Existing scenarios</h1>
        <p>
          Explore player POVs. Make your call before seeing the action and
          analysis.
        </p>
      </div>
      <LibrarySectionNav view="scenarios" />
      {saved.status === "fulfilled" && saved.value && (
        <ContinueSessionCard librarySection session={saved.value} />
      )}
      {saved.status === "rejected" && (
        <p role="status" className="quiet-note">
          Your saved session couldn’t load.{" "}
          <Link href="/history">View history</Link> or{" "}
          <a href={retryHref}>try again</a>.
        </p>
      )}
      {currentScenarios.status === "fulfilled" &&
        currentScenarios.value.length > 0 && (
          <nav className="surface-card" aria-label="Current Playlist Scenarios">
            <h2>Current Playlist Scenarios</h2>
            <ul>
              {currentScenarios.value.map(({ id, title }) => (
                <li key={id}>
                  <Link href={`/library/${id}`}>Resume {title}</Link>
                </li>
              ))}
            </ul>
          </nav>
        )}
      {currentScenarios.status === "rejected" && (
        <p role="status">
          Your current Playlist Scenarios couldn’t load.{" "}
          <a href={retryHref}>Try again</a>.
        </p>
      )}
      {viewer && replay.status === "fulfilled" && replay.value.length > 0 && (
        <ReplayItems
          key={viewer.id}
          items={replay.value}
          viewerId={viewer.id}
        />
      )}
      {replay.status === "rejected" && (
        <p role="status">
          Your replay items couldn’t load. <a href={retryHref}>Try again</a>.
        </p>
      )}
      {sample ? (
        <SampleView view="library" query={query} />
      ) : players.status === "fulfilled" || playlists.status === "fulfilled" ? (
        <ExploreLibrary
          key={
            untouched
              ? createHash("sha256")
                  .update(
                    JSON.stringify([
                      viewer.id,
                      query,
                      players,
                      playlists,
                      saved,
                    ]),
                  )
                  .digest("hex")
              : query
          }
          untouched={untouched}
          initialPlayers={
            players.status === "fulfilled"
              ? players.value
              : { players: [], nextCursor: null }
          }
          playlists={
            playlists.status === "fulfilled" ? playlists.value : undefined
          }
          unavailable={
            players.status === "rejected"
              ? "Scenarios"
              : playlists.status === "rejected"
                ? "Playlists"
                : undefined
          }
          query={query}
        />
      ) : (
        <section className="surface-card creator-empty" role="alert">
          <h2>The library couldn’t load.</h2>
          <p>Please try again. Your saved progress is safe.</p>
          <a className="button button-secondary" href={retryHref}>
            Retry library
          </a>
          {query && (
            <Link className="text-button" href="/library">
              Clear search
            </Link>
          )}
        </section>
      )}
    </main>
  );
}
