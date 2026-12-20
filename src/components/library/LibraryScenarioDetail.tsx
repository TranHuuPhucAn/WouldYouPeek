"use client";
import { useEffect, useLayoutEffect, useState } from "react";
import Link from "next/link";
import type { HistoryScenario } from "@/contracts/history";
import type { AccountUser } from "@/contracts/auth";
import { ChallengePlayer } from "@/components/challenge/ChallengePlayer";
import type { SessionSnapshot } from "@/contracts/session";
import type { LibraryScenarioPreview } from "@/contracts/library";
import { PreviewPanel } from "./PreviewPanel";
import styles from "./PreviewPanel.module.css";
import { savedScenarioHref } from "@/lib/saved-scenario-href";
import { useScenarioReplay } from "@/hooks/use-scenario-replay";
import { useScenarioReport } from "@/hooks/use-scenario-report";
import {
  ReportRequestStatus,
  ReportScenarioDialog,
} from "@/components/reports/ReportScenarioDialog";
import { analysisCredit } from "@/lib/analysis-credit";
import { ScenarioStart } from "./ScenarioStart";

/** One displayed publication owns its recording, context, and attribution. */
export function LibraryScenarioDetail({
  scenario,
  viewer,
  saved,
}: {
  scenario: LibraryScenarioPreview | null;
  viewer: AccountUser | null;
  saved?: HistoryScenario;
}) {
  const [start, setStart] = useState<SessionSnapshot>();
  useLayoutEffect(() => {
    if (start && window.scrollY)
      window.scrollTo({ top: 0, behavior: "instant" });
  }, [start]);
  const [displayed, setDisplayed] = useState(scenario);
  useEffect(() => setDisplayed(scenario), [scenario]);
  const report = useScenarioReport(
    viewer?.emailVerified ? viewer.id : null,
    setDisplayed,
  );

  if (start && viewer?.emailVerified)
    return (
      <div className="standalone-scenario">
        <ChallengePlayer
          key={start.id}
          initialSession={start}
          viewer={viewer}
          startedInPlace
          recapOnSessionPage
        />
      </div>
    );

  if (!displayed)
    return (
      <PreviewPanel label="Scenario preview" fallback="/library">
        <h1>This scenario isn’t available.</h1>
        <Link href="/library" className="primary-action">
          Browse scenarios
        </Link>
        {viewer?.emailVerified && (
          <p>
            <Link href="/history" className={styles.link}>
              View history
            </Link>
          </p>
        )}
      </PreviewPanel>
    );
  const returnTo = encodeURIComponent(`/library/${displayed.id}`);
  const source = displayed.source;
  const url = source?.kind === "uploaded" ? source.creditUrl : source?.url;
  return (
    <PreviewPanel
      label="Scenario preview"
      fallback="/library"
      actions={
        saved && viewer?.emailVerified ? (
          <SavedActions saved={saved} viewerId={viewer.id} />
        ) : (
          <ScenarioStart
            scenarioId={displayed.id}
            expectedContentVersion={displayed.contentVersion}
            viewer={viewer}
            onFreshStart={setStart}
          />
        )
      }
      details={
        <>
          <h2>Analysis</h2>
          <p className={styles.muted}>{analysisCredit(displayed)}</p>
          {source && (
            <>
              <h2>Recording</h2>
              {url ? (
                <a
                  className={styles.link}
                  target="_blank"
                  rel="noreferrer"
                  href={url}
                  aria-describedby="recording-warning"
                >
                  Source: {source.uploader} ↗
                </a>
              ) : (
                <p>Source: {source.uploader}</p>
              )}
              <p className={styles.muted} id="recording-warning">
                {source.kind === "uploaded"
                  ? "Creator-supplied recording"
                  : source.matchType === "ranked"
                    ? "Ranked player recording on YouTube"
                    : "Tournament recording on YouTube"}
                .{url && " Opening the source can reveal the outcome."}
              </p>
            </>
          )}
          <div className={styles.report}>
            {viewer?.emailVerified ? (
              <button
                className={styles.link}
                disabled={report.invalid}
                onClick={() =>
                  report.begin({
                    kind: "publication",
                    scenarioId: displayed.id,
                    contentVersion: displayed.contentVersion,
                  })
                }
              >
                Report a problem
              </button>
            ) : (
              <Link
                className={styles.link}
                href={`${viewer ? "/check-email" : "/sign-in"}?returnTo=${returnTo}`}
              >
                {viewer
                  ? "Verify email to report a problem"
                  : "Sign in to report a problem"}
              </Link>
            )}
            <ReportRequestStatus report={report} />
          </div>

          <ReportScenarioDialog report={report} />
        </>
      }
    >
      <span className={styles.topic}>{displayed.topic}</span>
      <h1>{displayed.title}</h1>
      <p className={styles.metadata}>
        <Link
          className={styles.link}
          href={`/library/players/${displayed.player.id}`}
        >
          {displayed.player.displayName}
        </Link>
        {source &&
          [source.map, source.agent]
            .filter(Boolean)
            .map((part, index) => <span key={index}> · {part}</span>)}
      </p>
      {source && (
        <p className={styles.muted}>
          Round {source.round} ·{" "}
          {source.side === "attack" ? "Attacking" : "Defending"} · Current Score{" "}
          {source.score}
        </p>
      )}
      <section aria-label="The situation">
        <h2>The situation</h2>
        <p>{displayed.context}</p>
      </section>
    </PreviewPanel>
  );
}

function SavedActions({
  saved,
  viewerId,
}: {
  saved: HistoryScenario;
  viewerId: string;
}) {
  const { replay, pending, error, dialog } = useScenarioReplay(
    viewerId,
    saved.scenarioId,
    saved.title,
    saved.active ?? undefined,
  );
  return (
    <div className="scenario-start">
      <Link
        className="primary-action"
        prefetch={false}
        href={savedScenarioHref(saved)}
      >
        {saved.completed ? "Review decision" : "Resume scenario"}
      </Link>
      {saved.completed && saved.replayAvailable && (
        <button
          className="secondary-action"
          type="button"
          disabled={pending}
          aria-busy={pending}
          onClick={replay}
        >
          Replay scenario
        </button>
      )}
      {pending && <p role="status">Opening Setup…</p>}
      {error && <p role="alert">{error}</p>}
      {dialog}
    </div>
  );
}
