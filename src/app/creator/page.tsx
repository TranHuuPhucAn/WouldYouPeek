import { isSamplePreview } from "@/lib/sample-preview/mode";
import { SampleView } from "@/components/preview/SampleView";
import Link from "next/link";
import { requirePageAccount } from "@/app/protected-page";
import { listOwnedScenarios } from "@/server/creator/service";
import { CreatorDashboard } from "@/components/creator/CreatorDashboard";
import { StudioHeader } from "@/components/creator/StudioHeader";
import styles from "@/components/creator/studio.module.css";
export default async function CreatorPage() {
  const sample = isSamplePreview();
  const viewer = sample ? null : await requirePageAccount("/creator");
  const initial =
    viewer?.role === "creator" ? await listOwnedScenarios() : null;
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
          <section className="surface-card">
            <h2>Enable creator access to get started.</h2>
            <p>
              Use a YouTube link, write your analysis, then review and publish
              your scenario. Creator access also keeps all learner features.
            </p>
            <Link className="button button-primary" href="/account">
              Manage creator access →
            </Link>
          </section>
        </>
      )}
    </main>
  );
}
