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
}: {
  params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = await params;
  if (isSamplePreview()) return <SampleView view="session" id={sessionId} />;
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
  return (
    <>
      <ChallengePlayer
        key={`${viewer.id}:${snapshot.id}`}
        viewer={viewer}
        initialSession={snapshot}
      />
      {snapshot.status === "in_progress" && (
        <RecordSessionResume
          key={snapshot.id}
          sessionId={snapshot.id}
          revision={snapshot.revision}
        />
      )}
    </>
  );
}
