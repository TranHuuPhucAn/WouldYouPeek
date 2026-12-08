import Link from "next/link";
import { scenarioEntryPath } from "@/lib/session/scenario-entry";
import type { LibraryScenarioPreview } from "@/contracts/library";

export function analysisLabel(item: LibraryScenarioPreview) {
  if (item.editorialOrigin === "curated")
    return "Curated · AI-authored analysis";
  return item.provenance === "ai-assisted"
    ? "Creator-reviewed · AI-assisted"
    : "Creator-reviewed";
}

export function ScenarioCard({
  scenario: item,
  showType = false,
}: {
  scenario: LibraryScenarioPreview;
  showType?: boolean;
}) {
  return (
    <article className="library-card-container">
      <Link
        className="library-card"
        href={scenarioEntryPath(item.id)}
        aria-label={item.title}
      >
        <span className="eyebrow">
          {showType && (
            <>
              <span>Scenario</span> ·{" "}
            </>
          )}
          {item.topic}
        </span>
        <h3>{item.title}</h3>
        <p>
          {item.player.displayName} · {item.source?.agent} · {item.source?.map}
        </p>
        <p className="library-context">{item.context}</p>
        <div className="library-card-footer">
          <span className="library-analysis-label">{analysisLabel(item)}</span>
          <span className="text-button">Explore scenario →</span>
        </div>
      </Link>
    </article>
  );
}
