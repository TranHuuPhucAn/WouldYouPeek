"use client";
import { useEffect, useId, useReducer, useRef } from "react";
import type { CreatorReviewPreview } from "@/contracts/creator";
import {
  createPreviewState,
  previewReducer,
  selectPreviewFeedback,
} from "@/lib/creator/preview-state";
import { useReviewPresentation } from "@/hooks/use-review-presentation";
import { DecisionPanel } from "@/components/challenge/DecisionPanel";
import { FeedbackPanel } from "@/components/challenge/FeedbackPanel";
import { ResultsPanel } from "@/components/challenge/ResultsPanel";
import { ScenarioHeader } from "@/components/challenge/ScenarioHeader";
import { ScenarioInformation } from "@/components/challenge/ScenarioInformation";
import { ScenarioPlayback } from "@/components/challenge/ScenarioPlayback";
import { ScenarioStage } from "@/components/challenge/ScenarioStage";
import { ReviewControls } from "@/components/challenge/ReviewControls";

export function ScenarioPreview({
  preview,
}: {
  preview: CreatorReviewPreview;
}) {
  return (
    <PreviewScenario
      key={`${preview.scenario.id}:${preview.scenario.revision}`}
      preview={preview}
    />
  );
}
function PreviewScenario({ preview }: { preview: CreatorReviewPreview }) {
  const [state, dispatch] = useReducer(
    previewReducer,
    undefined,
    createPreviewState,
  );
  const { challenge } = preview;
  const answer =
    state.phase === "review" && state.selectedOptionId
      ? selectPreviewFeedback(preview, state.selectedOptionId)
      : null;
  const mode =
    state.phase === "review"
      ? state.reviewMedia === "outcome"
        ? "reveal"
        : "review-setup"
      : state.phase;
  const scopeKey = JSON.stringify([
    "creator",
    preview.scenario.id,
    preview.scenario.revision,
    state.attempt,
  ]);
  const presentation = useReviewPresentation({
    scopeKey,
    answerKey: answer ? `${state.attempt}:${state.selectedOptionId}` : null,
    mode,
    requireContinue: true,
  });
  const showResults = !!answer && presentation.resultsReady;
  const playbackStage = useRef<HTMLDivElement>(null);
  const analysisId = useId(),
    heading = useRef<HTMLHeadingElement>(null),
    focusAnalysis = useRef(false);
  function viewAnalysis() {
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView?.({ block: "start" });
  }
  function showAnalysis() {
    focusAnalysis.current = true;
    presentation.showAnalysis();
  }
  useEffect(() => {
    if (focusAnalysis.current && presentation.analysisVisible) {
      focusAnalysis.current = false;
      viewAnalysis();
    }
  }, [presentation.analysisVisible]);
  function showMedia(media: "setup" | "outcome") {
    presentation.restartPlayback();
    dispatch({ type: "MEDIA", media });
    viewPlayback();
  }
  function viewPlayback() {
    playbackStage.current?.focus({ preventScroll: true });
    playbackStage.current?.scrollIntoView?.({ block: "start" });
  }
  useEffect(() => {
    if (state.attempt > 0) {
      playbackStage.current?.focus({ preventScroll: true });
      playbackStage.current?.scrollIntoView?.({
        block: "start",
        behavior: "instant",
      });
    }
  }, [state.attempt]);
  function replaySetup() {
    presentation.restartPlayback();
    dispatch({ type: "REPLAY_SETUP" });
  }
  if (
    challenge.setup.kind !== "youtube" &&
    challenge.setup.kind !== "uploaded-video"
  )
    return (
      <p role="alert">This saved preview has no supported player recording.</p>
    );
  return (
    <section
      className="creator-preview scenario-player"
      aria-label="Creator learner preview"
    >
      <div className="creator-preview-heading">
        <span className="eyebrow">LEARNER PREVIEW</span>
        <p>Creator preview — no session or progress is saved.</p>
      </div>
      <ScenarioHeader
        challenge={challenge}
        preview
        phase={
          state.phase === "review"
            ? presentation.analysisVisible
              ? "analysis"
              : showResults
                ? "results"
                : "continuation"
            : state.phase
        }
      />
      <ScenarioStage
        key={scopeKey}
        stageRef={playbackStage}
        source={challenge.setup.kind}
        onReplay={
          state.phase === "decision"
            ? replaySetup
            : presentation.restartPlayback
        }
        onSkipToResults={
          mode === "reveal" && !showResults
            ? presentation.skipToResults
            : undefined
        }
        playbackBlocked={presentation.status === "blocked"}
        decision={
          state.phase === "decision" && (
            <DecisionPanel
              information={<ScenarioInformation challenge={challenge} />}
              question={challenge.question}
              options={challenge.options}
              selectedOptionId={state.selectedOptionId}
              pending={false}
              error={null}
              onSelect={(optionId) => {
                if (challenge.options.some((option) => option.id === optionId))
                  dispatch({ type: "SELECT", optionId });
              }}
              onSubmit={() => {
                if (
                  state.selectedOptionId &&
                  selectPreviewFeedback(preview, state.selectedOptionId)
                )
                  dispatch({ type: "SUBMIT" });
              }}
            />
          )
        }
        results={
          showResults &&
          answer && (
            <ResultsPanel
              information={<ScenarioInformation challenge={challenge} />}
              options={challenge.options}
              answer={answer}
              analysisVisible={presentation.analysisVisible}
              onContinue={showAnalysis}
            />
          )
        }
      >
        <ScenarioPlayback
          challenge={challenge}
          answer={answer}
          mode={mode}
          context={{
            kind: "creator-scenario",
            scenarioId: preview.scenario.id,
            revision: preview.scenario.revision,
            phase: mode === "reveal" ? "reveal" : "setup",
          }}
          analysisVisible={presentation.analysisVisible}
          showingResults={showResults}
          hidePlayButton={showResults || mode === "decision"}
          playbackKey={presentation.playbackKey}
          autoplay={presentation.autoplay}
          onPlaybackEvent={presentation.onPlaybackEvent}
          onComplete={() => dispatch({ type: "SETUP_COMPLETE" })}
          onReadAnalysis={showAnalysis}
        />
      </ScenarioStage>
      {answer && presentation.analysisVisible && (
        <>
          <FeedbackPanel
            challenge={challenge}
            answer={answer}
            headingId={analysisId}
            headingRef={heading}
            expandOptions
          />
          <ReviewControls
            analysisVisible={presentation.analysisVisible}
            status={presentation.status}
            analysisId={analysisId}
            reviewMedia={state.reviewMedia}
            onShowAnalysis={showAnalysis}
            onViewAnalysis={viewAnalysis}
            onShowSetup={() => showMedia("setup")}
            onShowOutcome={() => showMedia("outcome")}
            onNext={() => dispatch({ type: "RESET" })}
            nextLabel="Try another choice"
          />
        </>
      )}
    </section>
  );
}
