import type { HistoryScenario } from "@/contracts/history";
export function savedScenarioHref(item: HistoryScenario) {
  const sessionPath = `/play/${item.sessionId}`;
  const query = new URLSearchParams({ review: item.scenarioId });
  if (item.reviewRevision !== undefined)
    query.set("reviewRevision", String(item.reviewRevision));
  return item.completed ? `${sessionPath}?${query}` : sessionPath;
}
