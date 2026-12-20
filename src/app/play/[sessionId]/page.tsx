import { isSamplePreview } from "@/lib/sample-preview/mode";
import { SampleView } from "@/components/preview/SampleView";
import { notFound } from "next/navigation";
import { requirePageAccount } from "@/app/protected-page";
import { getSession } from "@/server/training/service";
import { ApiError } from "@/server/http";
import { ChallengePlayer } from "@/components/challenge/ChallengePlayer";
import { RecordSessionResume } from "@/components/sessions/RecordSessionResume";
export default async function SavedSessionPage({
  params,
  searchParams,
}: {
  params: Promise<{ sessionId: string }>;
  searchParams: Promise<{ review?: string; reviewRevision?: string }>;
}) {
  const { sessionId } = await params;
  const { review, reviewRevision } = await searchParams;
  const reviewScenarioId = typeof review === "string" ? review : undefined;
  if (isSamplePreview())
    return (
      <SampleView
        view="session"
        id={sessionId}
        reviewScenarioId={reviewScenarioId}
      />
    );
  const viewer = await requirePageAccount(`/play/${sessionId}`);
  let snapshot;
  try {
    snapshot = await getSession(sessionId);
  } catch (error) {
    if (
      error instanceof ApiError &&
      ["SESSION_NOT_FOUND", "INVALID_REQUEST"].includes(error.code)
    )
      notFound();
    throw error;
  }
  // Only the visit timestamp belongs to the earlier revision. Playback
  // always receives the saved session at its current checkpoint.
  const revision =
    typeof reviewRevision === "string" ? Number(reviewRevision) : NaN;
  const reviewingDecision =
    snapshot.target.kind === "playlist" &&
    snapshot.items.some(
      (item) => item.challenge.id === reviewScenarioId && item.answer,
    );
  const visitRevision =
    reviewingDecision &&
    Number.isSafeInteger(revision) &&
    revision > 0 &&
    revision <= snapshot.revision
      ? revision
      : snapshot.revision;
  return (
    <>
      <ChallengePlayer
        key={`${viewer.id}:${snapshot.id}:${reviewScenarioId ?? ""}`}
        reviewScenarioId={reviewScenarioId}
        viewer={viewer}
        initialSession={snapshot}
      />
      <RecordSessionResume
        key={`${snapshot.id}:${reviewScenarioId ?? ""}`}
        sessionId={snapshot.id}
        revision={visitRevision}
      />
    </>
  );
}
