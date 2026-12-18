import type { ComponentPropsWithRef } from "react";
import type { ScenarioPlaybackStatus } from "@/lib/video/playback-events";

export function ReviewControls({
  analysisVisible,
  status,
  analysisId,
  reviewMedia,
  onShowAnalysis,
  onSkipToResults,
  onShowSetup,
  onShowOutcome,
  onNext,
  onViewAnalysis,
  nextLabel = "Next scenario",
  nextButton,
  mediaTabIndex,
  pending = false,
  preview = false,
}: {
  analysisVisible: boolean;
  status: ScenarioPlaybackStatus;
  analysisId: string;
  reviewMedia: "setup" | "outcome";
  onShowAnalysis: () => void;
  onSkipToResults?: () => void;
  onViewAnalysis: () => void;
  onShowSetup: () => void;
  onShowOutcome: () => void;
  onNext?: () => void;
  nextLabel?: string;
  nextButton?: Pick<
    ComponentPropsWithRef<"button">,
    "ref" | "aria-describedby" | "tabIndex"
  >;
  mediaTabIndex?: number;
  pending?: boolean;
  preview?: boolean;
}) {
  if (!analysisVisible) {
    const recoveryAction = (
      <button
        className="button button-secondary"
        onClick={onSkipToResults ?? onShowAnalysis}
      >
        {onSkipToResults ? "Skip to results" : "Read saved analysis"}
      </button>
    );
    return (
      <section className="continuation-status" aria-label="Continuation review">
        <span className="eyebrow">
          {preview ? "DECISION LOCKED" : "DECISION SAVED"}
        </span>
        <h2>Watch what happened next.</h2>
        {!onSkipToResults && (
          <p>
            The analysis will appear after the continuation. Use the player’s
            Play button if it hasn’t started.
          </p>
        )}
        {status === "blocked" || status === "error" ? (
          <div className="analysis-escape">
            <p>
              {status === "blocked"
                ? "Playback needs your permission to start."
                : "The recording is unavailable right now."}{" "}
              {preview
                ? "You can still view Results."
                : "Your saved analysis is still available."}
            </p>
            {recoveryAction}
          </div>
        ) : onSkipToResults ? (
          <div className="analysis-escape">{recoveryAction}</div>
        ) : (
          <details className="video-trouble">
            <summary>Video trouble?</summary>
            <p>
              If the video is slow or cannot play, you can still review your
              saved choice.
            </p>
            {recoveryAction}
          </details>
        )}
      </section>
    );
  }
  return (
    <div className="review-controls scenario-review-controls">
      <div className="review-replay-actions" aria-label="Review media">
        <button
          className="button button-secondary"
          aria-pressed={reviewMedia === "setup"}
          tabIndex={mediaTabIndex}
          onClick={onShowSetup}
        >
          Watch setup
        </button>
        <button
          className="button button-secondary"
          aria-pressed={reviewMedia === "outcome"}
          tabIndex={mediaTabIndex}
          onClick={onShowOutcome}
        >
          Watch continuation
        </button>
      </div>
      <a
        className="text-button"
        href={`#${analysisId}`}
        tabIndex={mediaTabIndex}
        onClick={(event) => {
          event.preventDefault();
          onViewAnalysis();
        }}
      >
        View analysis
      </a>
      {onNext && (
        <button
          {...nextButton}
          className="button button-primary"
          onClick={onNext}
          disabled={pending}
        >
          {pending ? "Saving…" : nextLabel}
          <span aria-hidden="true">→</span>
        </button>
      )}
    </div>
  );
}
