import { useEffect, useRef, useState } from "react";
import { RecordingControls } from "./RecordingControls";
import { timingFields, type TimingField } from "@/lib/creator/timing-state";
import { CREATOR_LIMITS as limits } from "@/lib/creator/content";
import {
  getTimingSummary,
  formatTimestampInput as timestamp,
} from "@/lib/creator/timestamps";
import type { YouTubePlayer } from "@/lib/video/youtube-api";

const PLAYING = 1;
const PAUSED = 2;
const BUFFERING = 3;
// Adjacent seek slider positions are 100 ms apart.
const SEEK_TOLERANCE = 0.05;

function pausedTime(state: number, position: number) {
  return state === PAUSED && Number.isFinite(position) && position >= 0
    ? Math.round(position * 1000) / 1000
    : null;
}

function canMark(state: number) {
  return state === PLAYING || state === PAUSED;
}

export type Marks = Record<TimingField, number | null>;
export function hasConfirmedMarks(
  marks: Marks,
): marks is Record<TimingField, number> {
  return timingFields.every((field) => marks[field] !== null);
}

const labels = {
  startSeconds: "Setup start",
  decisionSeconds: "Decision Point",
  endSeconds: "Continuation end",
};

function timingError(marks: Marks, time: number, duration: number | null) {
  if (time > limits.sourceSeconds)
    return "Choose a time within the first 12 hours.";
  if (duration !== null && time > duration)
    return "Choose a time within the recording.";
  const { setup, continuation } = getTimingSummary(marks);
  if (
    setup !== null &&
    (setup < limits.setupMinSeconds || setup > limits.setupMaxSeconds)
  )
    return `Setup must last between ${limits.setupMinSeconds} and ${limits.setupMaxSeconds} seconds.`;
  if (
    continuation !== null &&
    (continuation < limits.revealMinSeconds ||
      continuation > limits.revealMaxSeconds)
  )
    return `Continuation must last between ${limits.revealMinSeconds} and ${limits.revealMaxSeconds} seconds.`;
  if (
    marks.decisionSeconds === null &&
    marks.startSeconds !== null &&
    marks.endSeconds !== null
  ) {
    const gap =
      Math.round((marks.endSeconds - marks.startSeconds) * 1000) / 1000;
    if (
      gap < limits.setupMinSeconds + limits.revealMinSeconds ||
      gap > limits.setupMaxSeconds + limits.revealMaxSeconds
    )
      return "Leave 3 to 240 seconds between Setup start and Continuation end.";
  }
  return null;
}

export function MarkAndReview({
  playback,
  marks,
  renderNavigation,
  onTimingReady,
  onReplay,
  replaying,
  onConfirm,
}: {
  playback: { target: YouTubePlayer; state: number };
  marks: Marks;
  replaying: boolean;
  onReplay: (mode: "setup" | "reveal" | null) => void;
  onTimingReady: (ready: boolean) => void;
  renderNavigation: (showNext: boolean) => React.ReactNode;
  onConfirm: (marks: Marks) => void;
}) {
  const player = playback.target;
  const readTime = () => player.getCurrentTime?.() ?? NaN;
  const [time, setTime] = useState(readTime);
  const [volume, setVolume] = useState(
    () => (player.getVolume?.() ?? 100) / 100,
  );
  const returnFocus = useRef<TimingField | null>(null);
  const [seek, setSeek] = useState<{
    before: typeof playback;
    from: number;
    to: number;
  } | null>(null);
  const [proposal, setProposal] = useState<{
    field: TimingField;
    time: number | null;
  } | null>(null);
  const [warning, setWarning] = useState("");
  const [duration, setDuration] = useState(
    () => player.getDuration?.() || null,
  );
  const state = player.getPlayerState?.() ?? playback.state;
  const ready = Number.isFinite(time) && time >= 0 && duration !== null;
  const seeking = !!seek || state === BUFFERING;
  function discard() {
    setProposal(null);
    setWarning("The preview changed. Pause the recording and try again.");
  }
  useEffect(() => {
    const observe = () => {
      const position = player.getCurrentTime?.() ?? NaN;
      const current = player.getPlayerState?.() ?? playback.state;
      setTime(position);
      const length = player.getDuration?.() ?? 0;
      setDuration(Number.isFinite(length) && length > 0 ? length : null);
      // Some embeds start playing again after seekTo, even from a paused frame.
      if (seek && current === PLAYING) player.pauseVideo();
      if (
        seek &&
        current === PAUSED &&
        playback !== seek.before &&
        playback.state === PAUSED &&
        // A pause from before a small step can also fall inside the seek tolerance.
        Math.abs(position - seek.to) <
          Math.min(SEEK_TOLERANCE, Math.abs(seek.from - seek.to) || 0.001)
      ) {
        setSeek(null);
        setWarning("");
      }
      if (!proposal) return;
      const seconds = pausedTime(current, position);
      if (proposal.time === null) {
        if (seconds !== null) setProposal({ ...proposal, time: seconds });
      } else if (proposal.time !== seconds) discard();
    };
    observe();
    const timer = setInterval(observe, 200);
    return () => clearInterval(timer);
  }, [player, playback, proposal, seek]);
  useEffect(() => {
    if (!seek && proposal?.time !== null) return;
    const timer = setTimeout(() => {
      if (seek)
        setWarning(
          "The seek hasn’t finished. Try another position on the slider.",
        );
      else discard();
    }, 10000);
    return () => clearTimeout(timer);
  }, [seek, proposal]);
  useEffect(() => () => player.pauseVideo(), [player]);
  function propose(field: TimingField) {
    if (seeking || !canMark(player.getPlayerState())) return;
    setWarning("");
    returnFocus.current = field;
    player.pauseVideo();
    setProposal({ field, time: null });
  }
  const transport = {
    ready,
    playing: state === PLAYING,
    seeking,
    time: seek?.to ?? (ready ? time : 0),
    duration,
    volume,
    readTime,
    pause: () => player.pauseVideo(),
    play: async () => {
      player.unMute?.();
      player.playVideo();
    },
    setVolume: (value: number) => {
      player.unMute?.();
      player.setVolume?.(value * 100);
      setVolume(value);
    },
    seek: (value: number) => {
      if (!duration) return;
      const from = readTime();
      const to = Math.min(
        duration,
        Math.max(0, Math.round(value * 1000) / 1000),
      );
      if (from === to && !seek) return;
      setWarning("");
      setSeek({ before: playback, from, to });
      player.seekTo(to, true);
    },
  };
  const { startSeconds, decisionSeconds, endSeconds } = marks;
  const canAdvance = !proposal && hasConfirmedMarks(marks);
  useEffect(() => {
    onTimingReady(canAdvance);
    return () => onTimingReady(false);
  }, [canAdvance, onTimingReady]);
  if (proposal) {
    const next = { ...marks, [proposal.field]: proposal.time };
    const error =
      proposal.time === null
        ? null
        : timingError(next, proposal.time, duration);
    return (
      <>
        <div role="group" aria-label="Proposed mark">
          <strong aria-live="polite">
            {labels[proposal.field]} ·{" "}
            {proposal.time === null ? "Pausing…" : timestamp(proposal.time)}
          </strong>
          <div className="authoring-controls">
            {error && (
              <p role="alert" className="field-error">
                Check {labels[proposal.field]}. {error}
              </p>
            )}
            {proposal.time !== null && !error && (
              <button
                type="button"
                className="primary-action"
                onClick={() => {
                  if (
                    pausedTime(player.getPlayerState(), readTime()) !==
                    proposal.time
                  )
                    return discard();
                  onConfirm(next);
                  setProposal(null);
                }}
              >
                Confirm mark
              </button>
            )}
            <button
              type="button"
              autoFocus
              className="secondary-action"
              onClick={() => setProposal(null)}
            >
              Cancel
            </button>
          </div>
        </div>
        {renderNavigation(false)}
      </>
    );
  }
  return (
    <>
      <div>
        {!replaying && (
          <>
            <RecordingControls player={transport} />
            {!duration && (
              <p role="status">
                Waiting for the recording length before marking.
              </p>
            )}
            {seeking && !warning && (
              <p role="status">
                Waiting for the recording to pause at the selected frame before
                marking.
              </p>
            )}
            {warning && (
              <p role="alert" className="field-error">
                {warning}
              </p>
            )}
            <div className="timing-mark-controls">
              {timingFields.map((field) => (
                <div key={field}>
                  <strong>
                    {labels[field]} · {timestamp(marks[field]) || "Unset"}
                  </strong>
                  <button
                    type="button"
                    className="secondary-action"
                    autoFocus={returnFocus.current === field}
                    disabled={!ready || seeking || !canMark(state)}
                    onClick={() => propose(field)}
                  >
                    {marks[field] === null ? "Set" : "Replace"} {labels[field]}
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
        {startSeconds !== null && decisionSeconds !== null && (
          <p>
            Setup · {timestamp(startSeconds)} – {timestamp(decisionSeconds)}
          </p>
        )}
        {decisionSeconds !== null && endSeconds !== null && (
          <p>
            Continuation · {timestamp(decisionSeconds)} –{" "}
            {timestamp(endSeconds)}
          </p>
        )}
        {hasConfirmedMarks(marks) && (
          <>
            <p>We recommend checking both clips before continuing.</p>
            <div className="authoring-controls">
              <button
                type="button"
                className="secondary-action"
                onClick={() => onReplay("setup")}
              >
                Play full Setup
              </button>
              <button
                type="button"
                className="secondary-action"
                onClick={() => onReplay("reveal")}
              >
                Play full Continuation
              </button>
              {replaying && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => onReplay(null)}
                >
                  Return to marking
                </button>
              )}
            </div>
          </>
        )}
      </div>
      {renderNavigation(canAdvance)}
    </>
  );
}
