import { isSamplePreview } from "@/lib/sample-preview/mode";
import { SampleView } from "@/components/preview/SampleView";
import Link from "next/link";
import { requirePageAccount } from "@/app/protected-page";
import { listOwnedScenarios } from "@/server/creator/service";
import { CreatorDashboard } from "@/components/creator/CreatorDashboard";
import { getDeploymentCapabilities } from "@/server/deployment/capabilities";
export default async function CreatorPage() {
  const sample = isSamplePreview();
  const viewer = sample ? null : await requirePageAccount("/creator");
  const capabilities = sample
    ? { sourceMode: "youtube-only" as const }
    : await getDeploymentCapabilities();
  const initial =
    viewer?.role === "creator" ? await listOwnedScenarios() : null;
  return (
    <main className="page-shell">
      <div className="page-heading">
        <span className="eyebrow">CREATOR SPACE</span>
        <h1>Your perspective belongs here.</h1>
        <p>
          Frame the decision. Explore the alternatives. Help another player see
          more.
        </p>
      </div>
      {sample ? (
        <SampleView view="creator" />
      ) : initial && viewer ? (
        <CreatorDashboard
          key={viewer.id}
          creatorId={viewer.id}
          initial={initial}
          capabilities={capabilities}
        />
      ) : (
        <section className="surface-card">
          <h2>Enable creator access to get started.</h2>
          <p>
            {capabilities.sourceMode === "youtube-and-upload"
              ? "Use YouTube links or your uploaded recordings"
              : "Use a YouTube link"}
            , write your analysis, then review and publish them for learners.
            Creator access also keeps all learner features.
          </p>
          <Link className="button button-primary" href="/account">
            Manage creator access →
          </Link>
        </section>
      )}
    </main>
  );
}
