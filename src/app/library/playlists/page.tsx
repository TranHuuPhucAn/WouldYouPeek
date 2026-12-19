import { getPublicPageMetadata } from "@/server/metadata";
export function generateMetadata() {
  return getPublicPageMetadata({
    title: "Playlist library",
    path: "/library/playlists",
  });
}
import { getCurrentAccount } from "@/server/auth/guards";
import { getActiveSessionSummary } from "@/server/training/service";
import { listPublishedPlaylists } from "@/server/playlists/service";
import { LibraryView } from "@/components/library/LibraryView";
import { PlaylistLibrary } from "@/components/library/PlaylistLibrary";
export default async function LibraryPlaylistsPage({
  searchParams,
}: {
  searchParams: Promise<{ query?: string | string[] }>;
}) {
  const params = await searchParams,
    query = typeof params.query === "string" ? params.query.trim() : "";
  const viewer = await getCurrentAccount();
  const [catalogue, saved] = await Promise.allSettled([
    // Three complete landscape cards and a glimpse of the next.
    listPublishedPlaylists({ query, limit: 4 }),
    viewer?.emailVerified ? getActiveSessionSummary() : Promise.resolve(null),
  ]);
  return (
    <LibraryView view="playlists" query={query} saved={saved}>
      {catalogue.status === "fulfilled" ? (
        <PlaylistLibrary key={query} initial={catalogue.value} query={query} />
      ) : (
        <section className="surface-card creator-empty" role="alert">
          <h2>Playlists couldn’t load.</h2>
          <a
            className="button button-secondary"
            href={
              query
                ? `/library/playlists?query=${encodeURIComponent(query)}`
                : "/library/playlists"
            }
          >
            Retry playlists
          </a>
        </section>
      )}
    </LibraryView>
  );
}
