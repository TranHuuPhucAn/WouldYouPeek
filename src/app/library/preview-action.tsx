"use server";
import { getCurrentAccount } from "@/server/auth/guards";
import { getLibraryScenario } from "@/server/library/service";
import { getScenarioHistory } from "@/server/training/history";
import { LibraryScenarioDetail } from "@/components/library/LibraryScenarioDetail";
import { SampleView } from "@/components/preview/SampleView";
import { isSamplePreview } from "@/lib/sample-preview/mode";
import { isScenarioId, normalizeScenarioId } from "@/lib/scenario-id";
import { ApiError } from "@/server/http";

// Shared by direct visits and collection links. Only the matching progress row
// belongs to this viewer's response. Never open a session to build a preview.
export async function loadScenarioPreview(scenarioId: string) {
  if (isSamplePreview()) return <SampleView view="scenario" id={scenarioId} />;
  const viewer = await getCurrentAccount();
  const id = isScenarioId(scenarioId) ? normalizeScenarioId(scenarioId) : null;
  let scenario = null;
  if (id) {
    try {
      scenario = await getLibraryScenario(id);
    } catch (error) {
      if (!(
        error instanceof ApiError &&
        [
          "SCENARIO_UNAVAILABLE",
          "SCENARIO_NOT_FOUND",
          "INVALID_REQUEST",
          "CHALLENGE_NOT_FOUND",
        ].includes(error.code)
      ))
        throw error;
    }
  }
  const saved =
    scenario && viewer?.emailVerified
      ? (await getScenarioHistory()).scenarios.find(
          (item) => item.scenarioId === id,
        )
      : undefined;
  return (
    <LibraryScenarioDetail
      key={`${viewer?.id ?? "guest"}-${id}`}
      scenario={scenario}
      viewer={viewer}
      saved={saved}
    />
  );
}
