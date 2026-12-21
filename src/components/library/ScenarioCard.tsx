import { analysisCredit } from "@/lib/analysis-credit";
import type { ReactNode, Ref } from "react";
import { PreviewLink } from "./PreviewLink";
import { useId } from "react";
import { ProgressBadge } from "./ProgressBadge";
import type { CardProgress } from "@/contracts/progress";
import type { LibraryScenarioPreview } from "@/contracts/library";

import { LibraryCardCrosshair } from "./LibraryCardCrosshair";
import portrait from "./PortraitScenarioCard.module.css";
import styles from "./LibraryCard.module.css";

type CardDetails = Pick<
  LibraryScenarioPreview,
  "title" | "topic" | "context" | "editorialOrigin" | "provenance"
> & {
  player: { displayName: string };
  source?: { agent?: string | null; map?: string | null } | null;
};

export function analysisLabel(
  item: Pick<CardDetails, "editorialOrigin" | "provenance">,
) {
  if (item.editorialOrigin === "curated")
    return "Curated · AI-authored analysis";
  return item.provenance === "ai-assisted"
    ? "Creator-reviewed · AI-assisted"
    : "Creator-reviewed";
}

export function PortraitScenarioCard({
  scenario: item,
}: {
  scenario: LibraryScenarioPreview & CardProgress;
}) {
  const progressId = useId();
  return (
    <article className={portrait.card}>
      <PreviewLink
        href={`/library/${item.id}`}
        aria-label={item.title}
        aria-describedby={item.progress ? progressId : undefined}
      >
        <PortraitScenarioDetails item={item} players={playerLine(item)} />
        <ProgressBadge id={progressId} progress={item.progress} />
        <div className={portrait.footer}>
          <span>{analysisCredit(item)}</span>
          <strong>Open scenario →</strong>
        </div>
      </PreviewLink>
    </article>
  );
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
      <PreviewLink
        className={sharedCard ? styles.card : "library-card"}
        href={`/library/${item.id}`}
        aria-label={item.title}
        aria-disabled={navigationPending || undefined}
      >
        <CardContents item={item} sharedCard={sharedCard} />
      </PreviewLink>
      {children}
    </article>
  );
}

export function ScenarioCardButton({
  scenario,
  onOpen,
  ref,
  describedBy,
}: {
  scenario: CardDetails;
  onOpen: () => void;
  ref: Ref<HTMLButtonElement>;
  describedBy: string;
}) {
  return (
    <article className={styles.container}>
      <button
        className={styles.card}
        ref={ref}
        aria-describedby={describedBy}
        type="button"
        aria-label={scenario.title}
        onClick={onOpen}
      >
        <CardContents item={scenario} sharedCard />
      </button>
    </article>
  );
}

function playerLine(item: CardDetails) {
  return [item.player.displayName, item.source?.agent, item.source?.map]
    .filter(Boolean)
    .join(" · ");
}

export function ScenarioCardPreview({
  scenario,
  contextRef,
}: {
  scenario: CardDetails;
  contextRef: Ref<HTMLParagraphElement>;
}) {
  return (
    <article className={portrait.card} aria-label="Scenario Card preview">
      <div className={portrait.preview}>
        <PortraitScenarioDetails
          item={scenario}
          players={playerLine(scenario)}
          contextRef={contextRef}
        />
        <div className={portrait.footer}>
          <span>{analysisCredit(scenario)}</span>
        </div>
      </div>
    </article>
  );
}

function CardContents({
  item,
  sharedCard,
}: {
  item: CardDetails;
  sharedCard: boolean;
}) {
  return (
    <>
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
        <span className={sharedCard ? styles.credit : "library-analysis-label"}>
          {analysisLabel(item)}
        </span>
        <span className={sharedCard ? styles.action : "text-button"}>
          {sharedCard ? "Open scenario →" : "Explore scenario →"}
        </span>
      </div>
    </>
  );
}

export function PortraitScenarioDetails({
  item,
  players,
  contextRef,
}: {
  item: Pick<CardDetails, "topic" | "title" | "context">;
  players: string;
  contextRef?: Ref<HTMLParagraphElement>;
}) {
  return (
    <>
      <span className={portrait.topic}>{item.topic}</span>
      <h3>{item.title}</h3>
      <p>{players}</p>
      <p className={portrait.context} ref={contextRef}>
        {item.context}
      </p>
    </>
  );
}
