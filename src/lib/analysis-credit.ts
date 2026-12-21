import type { LibraryScenarioPreview } from "@/contracts/library";

export function analysisCredit(
  moment: Pick<LibraryScenarioPreview, "editorialOrigin" | "provenance">,
) {
  const origin = moment.editorialOrigin === "curated" ? "Curated · " : "";
  const analysis =
    moment.provenance === "ai"
      ? "AI-authored analysis"
      : moment.provenance === "ai-assisted"
        ? "Creator-reviewed · AI-assisted analysis"
        : "Creator-authored analysis";
  return `${origin}${analysis}`;
}
