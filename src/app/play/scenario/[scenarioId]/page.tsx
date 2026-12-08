import { notFound } from "next/navigation";
import { ScenarioEntry } from "@/components/library/ScenarioEntry";
import { SampleView } from "@/components/preview/SampleView";
import { isSamplePreview } from "@/lib/sample-preview/mode";
import { getCurrentAccount } from "@/server/auth/guards";
import { ApiError } from "@/server/http";
import { getLibraryScenario } from "@/server/library/service";

export default async function ScenarioEntryPage({
  params,
  searchParams,
}: {
  params: Promise<{ scenarioId: string }>;
  searchParams: Promise<{ replay?: string }>;
}) {
  const { scenarioId } = await params;
  const replay = (await searchParams).replay === "1";
  if (isSamplePreview())
    return <SampleView view="scenario-entry" id={scenarioId} />;
  try {
    const [scenario, viewer] = await Promise.all([
      getLibraryScenario(scenarioId),
      getCurrentAccount(),
    ]);
    return (
      <ScenarioEntry
        key={scenario.id}
        scenario={scenario}
        viewer={viewer}
        replay={replay}
      />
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
