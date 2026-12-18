"use client";

import type { ChallengeDetail } from "@/contracts/challenge";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

export function ScenarioStage({
  stageRef,
  panelRef,
  replayRef,
  source,
  decision,
  results,
  onReplay,
  replayDisabled = false,
  controlsInert = false,
  panelInert = controlsInert,
  fullscreenDisabled = false,
  overlayContent,
  onSkipToResults,
  playbackBlocked,
  children,
}: {
  stageRef: RefObject<HTMLDivElement | null>;
  panelRef?: RefObject<HTMLDivElement | null>;
  replayRef?: RefObject<HTMLButtonElement | null>;
  source: ChallengeDetail["setup"]["kind"];
  decision?: ReactNode;
  results?: ReactNode;
  onReplay: () => void;
  replayDisabled?: boolean;
  controlsInert?: boolean;
  panelInert?: boolean;
  fullscreenDisabled?: boolean;
  overlayContent?: ReactNode;
  onSkipToResults?: () => void;
  playbackBlocked?: boolean;
  children: ReactNode;
}) {
  const [fullscreen, setFullscreen] = useState(false);
  const localPanel = useRef<HTMLDivElement>(null);
  const panelElement = panelRef ?? localPanel;
  const actions = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  const [lastDecision, setLastDecision] = useState<{
    panel: ReactNode;
    playback: ReactNode;
  } | null>(null);
  if (decision && decision !== lastDecision?.panel) {
    setLastDecision({ panel: decision, playback: children });
  }
  const closing = !decision && !results ? lastDecision : null;
  const [overlay, setOverlay] = useState(false);
  useLayoutEffect(() => {
    if (!closing) return;
    const panel = panelElement.current;
    if (panel?.contains(document.activeElement)) {
      stageRef.current?.focus({ preventScroll: true });
    }
    const animations = panel?.getAnimations?.() ?? [];
    if (!animations.length) {
      setLastDecision(null);
      return;
    }
    let active = true;
    void Promise.allSettled(
      animations.map((animation) => animation.finished),
    ).then(() => {
      if (active) setLastDecision(null);
    });
    return () => {
      active = false;
    };
  }, [closing, stageRef, panelElement]);
  useLayoutEffect(() => {
    if (!decision) return;
    const panel = panelElement.current;
    const bar = actions.current;
    if (!panel || !bar) return;
    // A panel covering the picture starts above the playback actions.
    const update = () =>
      setOverlay(
        panel.getBoundingClientRect().top < bar.getBoundingClientRect().top,
      );
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(panel);
    return () => observer.disconnect();
  }, [!!decision, panelElement]);
  useEffect(() => {
    const update = () =>
      setFullscreen(document.fullscreenElement === stageRef.current);
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, [stageRef]);

  async function toggleFullscreen() {
    try {
      setError("");
      if (document.fullscreenElement === stageRef.current)
        await document.exitFullscreen();
      else await stageRef.current?.requestFullscreen();
    } catch {
      setError("Fullscreen is unavailable.");
    }
  }

  if (source !== "youtube" && source !== "uploaded-video")
    return <div className="scenario-stage">{children}</div>;
  const label = fullscreen ? "Exit fullscreen" : "Fullscreen";
  const replayLabel = decision ? "Replay setup" : "Replay continuation";
  return (
    <div
      className="scenario-stage recorded-stage"
      ref={stageRef}
      role="group"
      aria-label="Scenario playback"
      tabIndex={-1}
      data-overlay={overlay || undefined}
      data-panel={
        decision
          ? "decision"
          : results
            ? "results"
            : closing
              ? "closing"
              : undefined
      }
      onLoadedMetadataCapture={(event) => {
        const video = event.target;
        if (
          video instanceof HTMLVideoElement &&
          video.videoWidth &&
          video.videoHeight
        )
          event.currentTarget.style.setProperty(
            "--picture-ratio",
            String(video.videoWidth / video.videoHeight),
          );
      }}
    >
      <div className="scenario-screen">
        {/* Keep an embedded clip cued until the overlay has uncovered it. */}
        {closing && overlay && source === "youtube"
          ? closing.playback
          : children}
        <div
          ref={actions}
          className="scenario-player-actions"
          inert={controlsInert}
        >
          {(decision || results) && (
            <button
              ref={replayRef}
              type="button"
              aria-label={replayLabel}
              disabled={replayDisabled}
              onClick={() => {
                stageRef.current?.focus({ preventScroll: true });
                onReplay();
              }}
            >
              <svg
                viewBox="0 0 24 24"
                width="22"
                height="22"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M3 4v6h6M3.6 9a8.5 8.5 0 1 1 .5 7" />
              </svg>
              <span role="tooltip">{replayLabel}</span>
            </button>
          )}
          <button
            type="button"
            aria-label={label}
            disabled={fullscreenDisabled}
            onClick={toggleFullscreen}
          >
            <svg
              viewBox="0 0 24 24"
              width="22"
              height="22"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path
                d={
                  fullscreen
                    ? "M3 8h5V3m8 0v5h5M3 16h5v5m8 0v-5h5"
                    : "M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6"
                }
              />
            </svg>
            <span role="tooltip">{label}</span>
          </button>
        </div>
        {onSkipToResults && !closing && (
          <div className="scenario-skip">
            {playbackBlocked && (
              <span role="status">
                Playback needs your permission to start.
              </span>
            )}
            <button
              className="button button-secondary"
              type="button"
              onClick={onSkipToResults}
            >
              Skip to results
            </button>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        {(decision || results || closing) && (
          <div
            ref={panelElement}
            className="scenario-panel"
            inert={!!closing || panelInert}
          >
            {decision || results || closing?.panel}
          </div>
        )}
        {overlayContent}
      </div>
    </div>
  );
}
