import { isSamplePreview } from "@/lib/sample-preview/mode";
import LibraryPage from "../page";
import { loadScenarioPreview } from "../preview-action";
import { getLibraryScenario } from "@/server/library/service";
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
  const [library, preview] = await Promise.all([
    LibraryPage({ searchParams: Promise.resolve({}) }),
    loadScenarioPreview(scenarioId),
  ]);
  return (
    <>
      {library}
      {preview}
    </>
  );
}
