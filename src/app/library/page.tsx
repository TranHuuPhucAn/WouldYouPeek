import { initialRead } from "@/server/review-read";
import { isProgress } from "@/contracts/progress";
import { LibraryRetry } from "@/components/library/LibraryRetry";
import { isSamplePreview } from "@/lib/sample-preview/mode";
import { SampleView } from "@/components/preview/SampleView";
import { getPublicPageMetadata } from "@/server/metadata";
export function generateMetadata() {
  return getPublicPageMetadata({ title: "Scenario library", path: "/library" });
}
import { LibraryView } from "@/components/library/LibraryView";
import { getCurrentAccount } from "@/server/auth/guards";
import { getPlayers } from "@/server/players/service";
import { getActiveSessionSummary } from "@/server/training/service";
import { ExploreLibrary } from "@/components/library/ExploreLibrary";
export default async function LibraryPage({
  searchParams,
}: {
  searchParams: Promise<{
    query?: string | string[];
    progress?: string | string[];
  }>;
}) {
  const params = await searchParams;
  const query = typeof params.query === "string" ? params.query.trim() : "";
  const sample = isSamplePreview();
  const viewer = sample ? null : await getCurrentAccount();
  const progress = viewer?.emailVerified
    ? isProgress(params.progress)
      ? params.progress
      : "all"
    : undefined;
  const catalogueKey = JSON.stringify([viewer?.id, query, progress]);
  const [players, saved] = await Promise.allSettled([
    sample
      ? { players: [], nextCursor: null }
      : initialRead("library-initial", () =>
          getPlayers({ query, rows: true, progress }),
        ),
    viewer?.emailVerified ? getActiveSessionSummary() : null,
  ]);
  return (
    <LibraryView
      view="scenarios"
      query={query}
      progress={progress}
      saved={saved}
    >
      {sample ? (
        <SampleView view="library" query={query} />
      ) : players.status === "fulfilled" ? (
        <ExploreLibrary
          key={catalogueKey}
          progress={progress}
          query={query}
          initialPlayers={players.value}
        />
      ) : (
        <LibraryRetry key={catalogueKey} query={query} progress={progress} />
      )}
    </LibraryView>
  );
}
