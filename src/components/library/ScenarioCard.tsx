import Link from "next/link";
import type { LibraryScenarioPreview } from "@/contracts/library";

import styles from "./ScenarioCard.module.css";

export function analysisLabel(item: LibraryScenarioPreview) {
  if (item.editorialOrigin === "curated")
    return "Curated · AI-authored analysis";
  return item.provenance === "ai-assisted"
    ? "Creator-reviewed · AI-assisted"
    : "Creator-reviewed";
}

export function ScenarioCard({
  scenario: item,
  exploreCard = false,
}: {
  scenario: LibraryScenarioPreview;
  exploreCard?: boolean;
}) {
  return (
    <article className={exploreCard ? styles.container : "library-card-container"}>
      <Link
        className={exploreCard ? styles.card : "library-card"}
        href={`/library/${item.id}`}
        aria-label={item.title}
      >
        {exploreCard && (
          <svg
            className={styles.mark}
            viewBox="-68 -68 136 136"
            fill="none"
            stroke="currentColor"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M-68 0H-9 M9 0H68 M0 -68V-9 M0 9V68" strokeWidth="3" />
            <rect x="-9" y="-9" width="18" height="18" strokeWidth="2" />
          </svg>
        )}
        <span className={exploreCard ? styles.kicker : "eyebrow"}>
          {exploreCard && (
            <>
              <span>Scenario</span> ·{" "}
            </>
          )}
          {item.topic}
        </span>
        <h3>{item.title}</h3>
        <p className={exploreCard ? styles.meta : undefined}>
          {[item.player.displayName, item.source?.agent, item.source?.map]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <p className={exploreCard ? styles.context : "library-context"}>
          {item.context}
        </p>
        <div className={exploreCard ? styles.footer : "library-card-footer"}>
          <span className={exploreCard ? styles.credit : "library-analysis-label"}>
            {analysisLabel(item)}
          </span>
          <span className={exploreCard ? styles.action : "text-button"}>
            {exploreCard ? "Open scenario →" : "Explore scenario →"}
          </span>
        </div>
      </Link>
    </article>
  );
}
