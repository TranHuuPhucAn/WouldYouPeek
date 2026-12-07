"use client";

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
  recorded,
  decision,
  results,
  children,
}: {
  stageRef: RefObject<HTMLDivElement | null>;
  recorded: boolean;
  decision?: ReactNode;
  results?: ReactNode;
  children: ReactNode;
}) {
  const [fullscreen, setFullscreen] = useState(false);
  const [error, setError] = useState("");
  const lastDecision = useRef<ReactNode>(null);
  const [closing, setClosing] = useState<ReactNode>(null);
  useLayoutEffect(() => {
    const previous = lastDecision.current;
    lastDecision.current = decision;
    if (
      !decision &&
      !results &&
      previous &&
      window.matchMedia?.("(prefers-reduced-motion: no-preference)").matches
    ) {
      setClosing(previous);
      const timer = window.setTimeout(() => setClosing(null), 160);
      return () => window.clearTimeout(timer);
    }
    setClosing(null);
  }, [decision, results]);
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

  if (!recorded) return <div className="scenario-stage">{children}</div>;
  const label = fullscreen ? "Exit fullscreen" : "Fullscreen";
  return (
    <div
      className="scenario-stage recorded-stage"
      ref={stageRef}
      role="group"
      aria-label="Scenario playback"
      tabIndex={-1}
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
        {children}
        <button
          type="button"
          className="fullscreen-toggle"
          aria-label={label}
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
        {error && <p role="alert">{error}</p>}
        {(decision || results || closing) && (
          <div
            className="scenario-panel"
            inert={!!closing && !decision && !results}
          >
            {decision || results || closing}
          </div>
        )}
      </div>
    </div>
  );
}
