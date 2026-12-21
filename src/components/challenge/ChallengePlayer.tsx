"use client";
import { ReplacementDialog } from "@/components/sessions/ReplacementDialog";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import type { AccountUser } from "@/contracts/auth";
import type { SessionSnapshot } from "@/contracts/session";
import type { PlaybackMode } from "@/lib/video/segment-controller";
import { SessionPersistenceNotice } from "@/components/sessions/SessionPersistenceNotice";
import { EndSessionDialog } from "@/components/sessions/EndSessionDialog";
import { useScenarioReport } from "@/hooks/use-scenario-report";
import {
  ReportScenarioDialog,
  ReportRequestStatus,
} from "@/components/reports/ReportScenarioDialog";
import { useChallengeSession } from "@/hooks/use-challenge-session";
import { useReviewPresentation } from "@/hooks/use-review-presentation";
import { DecisionPanel } from "./DecisionPanel";
import { FeedbackPanel } from "./FeedbackPanel";
import { ResultsPanel } from "./ResultsPanel";
import { SessionRecap } from "./SessionRecap";
import { ScenarioHeader, type ScenarioPhase } from "./ScenarioHeader";
import { ScenarioInformation } from "./ScenarioInformation";
import { ScenarioContext } from "./ScenarioContext";
import { ScenarioPlayback } from "./ScenarioPlayback";
import { ScenarioStage } from "@/components/challenge/ScenarioStage";
import { ScenarioCollision } from "./ScenarioCollision";
import { ReplayScenario } from "./ReplayScenario";
import { ReviewControls } from "./ReviewControls";

export function ChallengePlayer({
  initialSession,
  reviewScenarioId,
  viewer,
  startedInPlace = false,
  recapOnSessionPage = false,
}: {
  initialSession: SessionSnapshot;
  reviewScenarioId?: string;
  startedInPlace?: boolean;
  recapOnSessionPage?: boolean;
  viewer: AccountUser;
}) {
  const session = useChallengeSession(
    initialSession,
    viewer.id,
    recapOnSessionPage,
  );
  // History can point at an answered item behind the session cursor.
  // Keep its media controls local and leave the active attempt untouched.
  const [savedMedia, setSavedMedia] = useState<"setup" | "outcome">("outcome");
  const active = session.state;
  const savedIndex = initialSession.items.findIndex(
    (entry, index) =>
      entry.challenge.id === reviewScenarioId &&
      entry.answer &&
      (entry.challenge.setup.kind === "youtube" ||
        entry.challenge.setup.kind === "uploaded-video") &&
      !(
        initialSession.phase === "review" &&
        initialSession.currentIndex === index
      ),
  );
  const saved = active.snapshot.items[savedIndex];
  const savedAnswer = saved?.answer;
  const historical = !!savedAnswer && active.phase !== "auth-required";
  const state = historical
    ? {
        ...active,
        currentIndex: savedIndex,
        challenge: saved.challenge,
        feedback: savedAnswer.result,
        phase: "review" as const,
        reviewMedia: savedMedia,
      }
    : active;
  const report = useScenarioReport(viewer.id);
  const [endOpen, setEndOpen] = useState(false);
  const terminal = state.phase === "complete" || state.phase === "ended";
  const answeredCount = state.snapshot.items.filter(
    (item) => item.answer,
  ).length;
  const challenge = state.challenge;
  const item = state.snapshot.items[state.currentIndex];
  const competingItem = state.snapshot.items.find(
    (entry) => entry.id === state.competingAnswerItemId,
  );
  const isDecision = state.phase === "decision" || state.phase === "submitting";
  const recorded =
    challenge?.setup.kind === "youtube" ||
    challenge?.setup.kind === "uploaded-video";
  const identityChanged = viewer.id !== state.viewerId;
  const reviewing =
    !identityChanged && state.phase === "review" && !!state.feedback;
  const mode: PlaybackMode = isDecision
    ? "decision"
    : reviewing
      ? state.reviewMedia === "outcome"
        ? "reveal"
        : "review-setup"
      : "setup";
  const scopeKey = JSON.stringify([
    viewer.id,
    state.snapshot.id,
    item?.id,
    challenge?.contentVersion,
  ]);
  const presentation = useReviewPresentation({
    scopeKey,
    answerKey: reviewing ? (item?.answer?.id ?? null) : null,
    mode,
    requireContinue: recorded,
    autoplayOnMount: startedInPlace && mode === "setup",
  });
  const showResults = reviewing && presentation.resultsReady;
  const heading = useRef<HTMLHeadingElement>(null);
  const playbackStage = useRef<HTMLDivElement>(null);
  const analysisHeading = useRef<HTMLHeadingElement>(null);
  const focusAnalysis = useRef(false);
  const analysisId = useId();
  const focusPlayer =
    recorded &&
    !terminal &&
    !historical &&
    (state.currentIndex > 0 || !!state.snapshot.replayRevisions);
  useEffect(() => {
    if (focusPlayer && playbackStage.current) {
      playbackStage.current.focus({ preventScroll: true });
      playbackStage.current.scrollIntoView?.({
        block: "start",
        behavior: "instant",
      });
      return;
    }
    heading.current?.focus({ preventScroll: startedInPlace && !terminal });
  }, [state.currentIndex, terminal, startedInPlace, focusPlayer]);
  useEffect(() => {
    if (focusAnalysis.current && presentation.analysisVisible) {
      focusAnalysis.current = false;
      viewAnalysis();
    }
  }, [presentation.analysisVisible]);
  function viewAnalysis() {
    analysisHeading.current?.focus({ preventScroll: true });
    analysisHeading.current?.scrollIntoView?.({ block: "start" });
  }
  function showAnalysis() {
    focusAnalysis.current = true;
    presentation.showAnalysis();
    if (presentation.analysisVisible) {
      focusAnalysis.current = false;
      viewAnalysis();
    }
  }
  function showMedia(media: "setup" | "outcome") {
    presentation.restartPlayback();
    if (historical) setSavedMedia(media);
    else if (media === "setup") session.showReviewSetup();
    else session.showReviewOutcome();
    if (recorded) {
      playbackStage.current?.focus({ preventScroll: true });
      playbackStage.current?.scrollIntoView?.({ block: "start" });
    }
  }
  function replaySetup() {
    presentation.restartPlayback();
    session.replaySetup();
  }
  const decisionPending =
    state.pending || state.phase === "submitting" || state.unresolved;
  const decisionPanel = isDecision && challenge && (
    <DecisionPanel
      information={
        recorded &&
        !decisionPending && <ScenarioInformation challenge={challenge} />
      }
      question={challenge.question}
      options={challenge.options}
      selectedOptionId={state.selectedOptionId}
      pending={decisionPending}
      error={state.error}
      onRetry={
        recorded &&
        state.unresolved &&
        !state.pending &&
        session.pendingKind === "answer"
          ? session.retrySave
          : undefined
      }
      onSelect={session.selectOption}
      onSubmit={session.submitSelection}
      onReplay={recorded ? undefined : replaySetup}
    />
  );
  const phase: ScenarioPhase =
    state.phase === "submitting"
      ? "saving"
      : isDecision
        ? "decision"
        : reviewing
          ? presentation.analysisVisible
            ? "analysis"
            : showResults
              ? "results"
              : "continuation"
          : "setup";
  const persistenceNotice = (
    <SessionPersistenceNotice
      pending={state.pending}
      error={state.error}
      unresolved={
        state.unresolved &&
        !(recorded && isDecision && session.pendingKind === "answer")
      }
      onRetry={session.retrySave}
      ending={session.pendingKind === "end"}
    />
  );
  const endAction = !historical &&
    !identityChanged &&
    state.phase !== "auth-required" &&
    answeredCount < state.snapshot.items.length && (
      <div className="session-end-action" tabIndex={-1}>
        <button
          className="text-button"
          disabled={state.pending || state.unresolved || report.open}
          onClick={() => setEndOpen(true)}
        >
          End session early
        </button>
        {!recorded && (state.pending || state.unresolved) && (
          <p className="quiet-note">
            Confirm the pending save before ending this session.
          </p>
        )}
      </div>
    );
  const playerActions = challenge && item && (
    <>
      {reviewing && !historical && (
        <ReplayScenario
          compact={recorded}
          key={item.answer?.id}
          viewerId={viewer.id}
          sessionId={state.snapshot.id}
          scenarioId={challenge.id}
          title={challenge.title}
          revision={state.snapshot.revision}
          disabled={decisionPending || endOpen || report.open}
        />
      )}
      <div className={recorded ? undefined : "report-entry"}>
        <button
          className="text-button"
          disabled={
            state.pending || state.unresolved || endOpen || report.invalid
          }
          onClick={() =>
            report.begin({
              kind: "session-item",
              sessionId: state.snapshot.id,
              itemId: item.id,
            })
          }
        >
          Report a problem
        </button>
      </div>
    </>
  );
  const inPlayback =
    !terminal &&
    !identityChanged &&
    state.phase !== "auth-required" &&
    (historical || state.snapshot.scenarioOwner === undefined);
  const showNoticeBelowPlayback = inPlayback && !recorded && startedInPlace;
  return (
    <div>
      {session.oldest && (
        <ReplacementDialog
          session={session.oldest}
          returnFocus={session.startOpener}
          onContinue={session.confirmReplacement}
          onDismiss={session.dismissReplacement}
        />
      )}
      {!showNoticeBelowPlayback &&
        (!recorded || !inPlayback) &&
        persistenceNotice}
      {competingItem?.answer &&
        !identityChanged &&
        state.phase !== "auth-required" && (
          <div className="status-panel">
            <p role="status">
              A different choice was already saved for{" "}
              {competingItem.challenge.title}.
            </p>
            {!terminal && competingItem.id !== item?.id && (
              <details>
                <summary>Review the saved choice</summary>
                <FeedbackPanel
                  challenge={competingItem.challenge}
                  answer={competingItem.answer.result}
                />
              </details>
            )}
          </div>
        )}
      {terminal && !identityChanged ? (
        <>
          <h2 className="sr-only" ref={heading} tabIndex={-1}>
            Session recap
          </h2>
          <SessionRecap
            items={state.snapshot.items}
            sessionId={state.snapshot.id}
            viewerId={viewer.id}
            onRestart={session.restart}
            pending={state.pending}
            completedAt={state.snapshot.completedAt}
            endedAt={state.snapshot.endedAt}
            status={state.snapshot.status === "ended" ? "ended" : "completed"}
            title={state.snapshot.title}
            playlist={state.snapshot.playlist}
          />
        </>
      ) : (
        <main className="play-shell scenario-player">
          {state.phase === "auth-required" || identityChanged ? (
            <div className="status-panel">
              <h1>Sign in to continue.</h1>
              <p>Your confirmed progress is saved.</p>
              <Link href="/sign-in" className="button button-primary">
                Sign in
              </Link>
            </div>
          ) : !historical && state.snapshot.scenarioOwner !== undefined ? (
            <ScenarioCollision
              key={JSON.stringify([
                state.snapshot.id,
                state.snapshot.revision,
                state.snapshot.scenarioOwner,
              ])}
              snapshot={state.snapshot}
              viewerId={viewer.id}
            />
          ) : challenge && item ? (
            <>
              <ScenarioHeader
                challenge={challenge}
                phase={phase}
                index={state.currentIndex}
                total={state.snapshot.items.length}
                title={
                  state.snapshot.playlist ? state.snapshot.title : undefined
                }
                playlist={state.snapshot.playlist}
                headingRef={heading}
                actions={
                  recorded && (
                    <>
                      {playerActions}
                      {endAction}
                    </>
                  )
                }
                notice={
                  recorded &&
                  (state.pending || state.error) &&
                  !(isDecision && session.pendingKind === "answer") &&
                  persistenceNotice
                }
              />
              <ScenarioStage
                key={scopeKey}
                stageRef={playbackStage}
                source={challenge.setup.kind}
                onReplay={
                  isDecision ? replaySetup : presentation.restartPlayback
                }
                replayDisabled={decisionPending}
                decision={recorded && decisionPanel}
                onSkipToResults={
                  reviewing && mode === "reveal" && !showResults
                    ? presentation.skipToResults
                    : undefined
                }
                playbackBlocked={presentation.status === "blocked"}
                results={
                  showResults &&
                  state.feedback && (
                    <ResultsPanel
                      options={challenge.options}
                      information={
                        <ScenarioInformation challenge={challenge} />
                      }
                      answer={state.feedback}
                      analysisVisible={presentation.analysisVisible}
                      onContinue={showAnalysis}
                    />
                  )
                }
              >
                <ScenarioPlayback
                  challenge={challenge}
                  answer={reviewing ? state.feedback : null}
                  mode={mode}
                  context={{
                    kind: "session-item",
                    sessionId: state.snapshot.id,
                    itemId: item.id,
                    phase: mode === "reveal" ? "reveal" : "setup",
                  }}
                  analysisVisible={presentation.analysisVisible}
                  showingResults={showResults}
                  hidePlayButton={showResults || mode === "decision"}
                  playbackKey={presentation.playbackKey}
                  autoplay={presentation.autoplay}
                  suspended={
                    endOpen ||
                    report.open ||
                    (session.pendingKind === "end" &&
                      (state.pending || state.unresolved))
                  }
                  onPlaybackEvent={presentation.onPlaybackEvent}
                  onComplete={session.completeSetup}
                  onReadAnalysis={showAnalysis}
                  setupPlayLabel={
                    state.snapshot.target.kind === "scenario"
                      ? "Play setup"
                      : undefined
                  }
                />
              </ScenarioStage>
              {showNoticeBelowPlayback && persistenceNotice}
              {!recorded && <ScenarioContext challenge={challenge} />}
              {!recorded && state.phase === "setup" && (
                <div className="scenario-watch-note">
                  <span className="eyebrow">WATCH THE SETUP</span>
                  <h2>Your call is coming up.</h2>
                  <p>
                    Read the situation. You will choose when the video pauses.
                  </p>
                </div>
              )}
              {!recorded && decisionPanel}
              {reviewing && state.feedback && (
                <>
                  {presentation.analysisVisible && (
                    <FeedbackPanel
                      challenge={challenge}
                      answer={state.feedback}
                      headingId={analysisId}
                      headingRef={analysisHeading}
                      expandOptions={recorded}
                    />
                  )}
                  {(!recorded || presentation.analysisVisible) && (
                    <ReviewControls
                      analysisVisible={presentation.analysisVisible}
                      status={presentation.status}
                      analysisId={analysisId}
                      reviewMedia={state.reviewMedia}
                      onShowAnalysis={showAnalysis}
                      onViewAnalysis={viewAnalysis}
                      onShowSetup={() => showMedia("setup")}
                      onShowOutcome={() => showMedia("outcome")}
                      onNext={historical ? undefined : session.nextChallenge}
                      nextLabel={
                        state.currentIndex === state.snapshot.items.length - 1
                          ? "Finish session"
                          : "Next scenario"
                      }
                      pending={state.pending}
                    />
                  )}
                  {historical && (
                    <Link
                      href={`/play/${state.snapshot.id}`}
                      className="text-button"
                    >
                      {state.snapshot.status === "in_progress"
                        ? "Resume playlist"
                        : "Session recap"}
                    </Link>
                  )}
                </>
              )}
              {!recorded && playerActions}
            </>
          ) : null}
          {(!recorded || state.snapshot.scenarioOwner !== undefined) &&
            endAction}
        </main>
      )}
      <EndSessionDialog
        open={
          endOpen &&
          !terminal &&
          !identityChanged &&
          state.phase !== "auth-required"
        }
        answeredCount={answeredCount}
        totalCount={state.snapshot.items.length}
        hasUnsubmittedChoice={!!state.selectedOptionId && !item?.answer}
        pending={state.pending}
        unresolved={state.unresolved}
        error={state.error}
        onClose={() => setEndOpen(false)}
        onRetry={session.retrySave}
        onConfirm={() => void session.endSessionEarly(state.snapshot.revision)}
      />
      <ReportRequestStatus report={report} />
      <ReportScenarioDialog report={report} />
      <footer className="site-footer">
        <span>MAKE THE CALL. THEN LEARN WHY.</span>
        <span>
          Would You Peek? <span className="footer-dot">·</span> Player POV
          practice
        </span>
      </footer>
    </div>
  );
}
