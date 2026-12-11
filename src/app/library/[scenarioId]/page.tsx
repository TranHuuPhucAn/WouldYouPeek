import { isSamplePreview } from "@/lib/sample-preview/mode";
import { SampleView } from "@/components/preview/SampleView";
import { notFound, redirect } from "next/navigation";
import { getCurrentAccount } from "@/server/auth/guards";
import { getLibraryScenario } from "@/server/library/service";
import { getActiveSessionSummary, getSession } from "@/server/training/service";
import { ApiError } from "@/server/http";
import { LibraryScenarioDetail } from "@/components/library/LibraryScenarioDetail";
import { RecordSessionResume } from "@/components/sessions/RecordSessionResume";
import { isScenarioId, normalizeScenarioId } from "@/lib/scenario-id";
import {
  getPublicPageMetadata,
  getUnavailableMetadata,
} from "@/server/metadata";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ scenarioId: string }>;
}) {
  const { scenarioId } = await params;
  if (isSamplePreview())
    return { title: "Sample Library", robots: { index: false, follow: false } };
  try {
    const item = await getLibraryScenario(scenarioId);
    return getPublicPageMetadata({
      title: item.title,
      description: `Study a ${item.player.displayName} decision. Watch the setup and make your call.`,
      path: `/library/${item.id}`,
    });
  } catch {
    return getUnavailableMetadata("Scenario unavailable");
  }
}
export default async function LibraryScenarioPage({
  params,
}: {
  params: Promise<{ scenarioId: string }>;
}) {
  const { scenarioId } = await params;
  if (isSamplePreview()) return <SampleView view="scenario" id={scenarioId} />;
  if (!isScenarioId(scenarioId)) notFound();
  const id = normalizeScenarioId(scenarioId);
  const viewer = await getCurrentAccount();
  const playerKey = `${viewer?.id ?? "guest"}-${id}`;
  const active = viewer?.emailVerified
    ? await getActiveSessionSummary(id)
    : null;
  if (active && active.target.kind !== "scenario")
    redirect(`/play/${active.id}`);
  if (active?.target.kind === "scenario" && active.target.scenarioId === id) {
    const session = await getSession(active.id);
    if (session.status === "in_progress")
      return (
        <>
          <LibraryScenarioDetail
            key={playerKey}
            scenario={null}
            viewer={viewer}
            initialSession={session}
          />
          <RecordSessionResume
            key={session.id}
            sessionId={session.id}
            revision={session.revision}
          />
        </>
      );
  }
  try {
    const item = await getLibraryScenario(id);
    return (
      <LibraryScenarioDetail key={playerKey} scenario={item} viewer={viewer} />
    );
  } catch (error) {
    if (
      error instanceof ApiError &&
      [
        "SCENARIO_UNAVAILABLE",
        "SCENARIO_NOT_FOUND",
        "INVALID_REQUEST",
        "CHALLENGE_NOT_FOUND",
      ].includes(error.code)
    )
      notFound();
    throw error;
  }
}
