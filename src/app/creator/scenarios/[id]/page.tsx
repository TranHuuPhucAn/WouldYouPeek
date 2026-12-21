import { isSamplePreview } from "@/lib/sample-preview/mode";
import { SampleView } from "@/components/preview/SampleView";
import { notFound } from "next/navigation";
import { requirePageCreator } from "@/app/protected-page";
import { findOwnedScenario } from "@/server/creator/service";
import { ApiError } from "@/server/http";
import styles from "@/components/creator/ScenarioEditor.module.css";
import { ScenarioEditor } from "@/components/creator/ScenarioEditor";
import { getDeploymentCapabilities } from "@/server/deployment/capabilities";
export default async function CreatorScenarioPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (isSamplePreview())
    return (
      <main className="page-shell">
        <SampleView view="editor" id={id} />
      </main>
    );
  const viewer = await requirePageCreator(`/creator/scenarios/${id}`);
  try {
    const initial = await findOwnedScenario(id);
    const capabilities = await getDeploymentCapabilities();
    return (
      <main className={`product ${styles.page}`}>
        <ScenarioEditor
          key={`${viewer.id}-${id}`}
          initial={initial}
          viewerId={viewer.id}
          capabilities={capabilities}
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
