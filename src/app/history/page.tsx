import { isSamplePreview } from "@/lib/sample-preview/mode";
import { SampleView } from "@/components/preview/SampleView";
import { getPrivatePageMetadata } from "@/server/metadata";
export const metadata = getPrivatePageMetadata("Your saved sessions");
import { requirePageAccount } from "@/app/protected-page";
import { getScenarioHistory } from "@/server/training/history";
import { SessionHistory } from "@/components/sessions/SessionHistory";
export default async function HistoryPage() {
  const sample = isSamplePreview();
  const viewer = sample ? null : await requirePageAccount("/history");
  const history = sample ? null : await getScenarioHistory();
  return (
    <main className="page-shell history-shell">
      <div className="page-heading">
        <span className="eyebrow">YOUR PROGRESS</span>
        <h1>Return to your decisions.</h1>
        <p>
          Revisit the conditions and alternatives. Matching the pro is a
          comparison, not a skill score.
        </p>
      </div>
      {history && viewer ? (
        <SessionHistory key={viewer.id} viewerId={viewer.id} {...history} />
      ) : (
        <SampleView view="history" />
      )}
    </main>
  );
}
