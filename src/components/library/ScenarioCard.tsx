import type { ReactNode } from "react";
import Link from "next/link";
import type { LibraryScenarioPreview } from "@/contracts/library";

import { LibraryCardCrosshair } from "./LibraryCardCrosshair";
import styles from "./LibraryCard.module.css";

export function analysisLabel(item: LibraryScenarioPreview) {
  if (item.editorialOrigin === "curated")
    return "Curated · AI-authored analysis";
  return item.provenance === "ai-assisted"
    ? "Creator-reviewed · AI-assisted"
    : "Creator-reviewed";
}

export function ScenarioCard({
  scenario: item,
  sharedCard = false,
  navigationPending = false,
  children,
}: {
  scenario: LibraryScenarioPreview;
  sharedCard?: boolean;
  navigationPending?: boolean;
  children?: ReactNode;
}) {
  return (
    <article
      className={sharedCard ? styles.container : "library-card-container"}
    >
      <Link
        className={sharedCard ? styles.card : "library-card"}
        href={`/library/${item.id}`}
        aria-label={item.title}
        aria-disabled={navigationPending || undefined}
        onNavigate={
          navigationPending ? (event) => event.preventDefault() : undefined
        }
      >
        {sharedCard && <LibraryCardCrosshair />}
        <span className={sharedCard ? styles.kicker : "eyebrow"}>
          {sharedCard && (
            <>
              <span>Scenario</span> ·{" "}
            </>
          )}
          {item.topic}
        </span>
        <h3>{item.title}</h3>
        <p className={sharedCard ? styles.meta : undefined}>
          {[item.player.displayName, item.source?.agent, item.source?.map]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <p className={sharedCard ? styles.context : "library-context"}>
          {item.context}
        </p>
        <div className={sharedCard ? styles.footer : "library-card-footer"}>
          <span
            className={sharedCard ? styles.credit : "library-analysis-label"}
          >
            {analysisLabel(item)}
          </span>
          <span className={sharedCard ? styles.action : "text-button"}>
            {sharedCard ? "Open scenario →" : "Explore scenario →"}
          </span>
        </div>
      </Link>
      {children}
    </article>
  );
}
