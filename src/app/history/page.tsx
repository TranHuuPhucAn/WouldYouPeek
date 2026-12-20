import { isSamplePreview } from "@/lib/sample-preview/mode";
import { SampleView } from "@/components/preview/SampleView";
import { getPrivatePageMetadata } from "@/server/metadata";
export const metadata = getPrivatePageMetadata("Your saved sessions");
import { requirePageAccount } from "@/app/protected-page";
import { getScenarioHistory } from "@/server/training/history";
import { SessionHistory } from "@/components/sessions/SessionHistory";
import { PageHero } from "@/components/PageHero";
import browse from "@/components/library/LibraryView.module.css";
export default async function HistoryPage() {
  const sample = isSamplePreview();
  const viewer = sample ? null : await requirePageAccount("/history");
  const history = sample ? null : await getScenarioHistory();
  return (
    <main className={`product ${browse.library}`}>
      <PageHero
        title="History"
        description="Resume a session or revisit a decision."
      />
      {history && viewer ? (
        <SessionHistory key={viewer.id} viewerId={viewer.id} {...history} />
      ) : (
        <SampleView view="history" />
      )}
    </main>
  );
}
