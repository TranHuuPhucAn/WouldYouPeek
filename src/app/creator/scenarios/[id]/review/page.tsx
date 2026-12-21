import { isSamplePreview } from "@/lib/sample-preview/mode";
import { SampleView } from "@/components/preview/SampleView";
import { notFound } from "next/navigation";
import { requirePageCreator } from "@/app/protected-page";
import { findOwnedScenario, getReviewPreview } from "@/server/creator/service";
import { ApiError } from "@/server/http";
import { CreatorReview } from "@/components/creator/CreatorReview";
import { getDeploymentCapabilities } from "@/server/deployment/capabilities";
export default async function CreatorReviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (isSamplePreview())
    return (
      <main className="page-shell">
        <SampleView view="review" id={id} />
      </main>
    );
  const viewer = await requirePageCreator(`/creator/scenarios/${id}/review`);
  try {
    const initial = await findOwnedScenario(id);
    const capabilities = await getDeploymentCapabilities();
    const youtubeOnly = capabilities.sourceMode === "youtube-only";
    let preview = null,
      error: string | undefined;
    if (
      initial.readiness.canReview &&
      !(youtubeOnly && initial.draft.content.source.kind === "uploaded")
    ) {
      try {
        preview = await getReviewPreview(id, initial.revision);
      } catch (failure) {
        if (
          failure instanceof ApiError &&
          ["SCENARIO_CONFLICT", "DRAFT_NOT_READY"].includes(failure.code)
        )
          error =
            "The saved draft changed while this review opened. Reload the latest review.";
        else throw failure;
      }
    }
    return (
      <main className="page-shell">
        <CreatorReview
          key={`${viewer.id}-${id}`}
          initial={initial}
          initialPreview={preview}
          initialError={error}
          youtubeOnly={youtubeOnly}
          viewerId={viewer.id}
        />
      </main>
    );
  } catch (error) {
    if (
      error instanceof ApiError &&
      ["SCENARIO_NOT_FOUND", "INVALID_REQUEST"].includes(error.code)
    )
      notFound();
    throw error;
  }
}
