import { initialRead } from "@/server/review-read";
import { isSamplePreview } from "@/lib/sample-preview/mode";
import { SampleView } from "@/components/preview/SampleView";
import Link from "next/link";
import { Recovery } from "@/components/Recovery";
import { requirePageAccount } from "@/app/protected-page";
import { listOwnedScenarios } from "@/server/creator/service";
import { CreatorDashboard } from "@/components/creator/CreatorDashboard";
import { StudioHeader } from "@/components/creator/StudioHeader";
import styles from "@/components/creator/studio.module.css";
export default async function CreatorPage() {
  const sample = isSamplePreview();
  const viewer = sample ? null : await requirePageAccount("/creator");
  const initial =
    viewer?.role === "creator"
      ? await initialRead("creator-initial", () => listOwnedScenarios())
      : null;
  return (
    <main className={`product ${styles.studio}`}>
      {sample ? (
        <SampleView view="creator" />
      ) : initial && viewer ? (
        <CreatorDashboard
          key={viewer.id}
          creatorId={viewer.id}
          initial={initial}
        />
      ) : (
        <>
          <StudioHeader />
          <Recovery
            inline
            title="Enable creator access to get started."
            description="Turn on creator access in Account settings to publish scenarios and playlists. You’ll keep all learner features."
          >
            <Link className="primary-action" href="/account">
              Account settings →
            </Link>
          </Recovery>
        </>
      )}
    </main>
  );
}
