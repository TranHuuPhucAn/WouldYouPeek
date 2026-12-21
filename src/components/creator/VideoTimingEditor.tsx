"use client";
import { useEffect, useRef, useState } from "react";
import type { CreatorDraftContent, ValidationIssue } from "@/contracts/creator";
import { useAuthoringVideo } from "@/hooks/use-authoring-video";
import {
  applyMarkedTime,
  applyTypedTime,
  applyTimingValues,
  createTimingState,
  timingFields,
  timingInputIssues,
  type TimingField,
  type TimingState,
} from "@/lib/creator/timing-state";
import { formatTimestampInput } from "@/lib/creator/timestamps";
import { ConfirmationDialog } from "../ConfirmationDialog";
import { RecordingControls } from "./RecordingControls";
import { TimingFields } from "./TimingFields";
import { validateSegment } from "@/lib/video/segment-controller";

export function SourceRecording({
  source,
}: {
  source: CreatorDraftContent["source"];
}) {
  const player = useAuthoringVideo(source);
  return player.hasSource ? (
    <section className="authoring-player" aria-label="Recording preview">
      <AuthoringRecording player={player} onControl={() => {}} />
    </section>
  ) : (
    <p className="quiet-note">
      Add a supported YouTube link to preview the recording.
    </p>
  );
}

function AuthoringRecording({
  player,
  onControl,
}: {
  player: ReturnType<typeof useAuthoringVideo>;
  onControl: () => void;
}) {
  return (
    <>
      <div className="authoring-viewport">
        {player.uploaded ? (
          player.sourceUrl && (
            <video
              ref={player.nativeElementRef}
              src={player.sourceUrl}
              playsInline
              preload="metadata"
              aria-label="Source recording for manual timing"
              {...player.nativeHandlers}
            />
          )
        ) : (
          <div className="youtube-viewport" ref={player.youtubeHost} />
        )}
      </div>
      {player.error && (
        <div role="alert" className="creator-alert">
          <p>{player.error}</p>
          <button
            type="button"
            className="button button-secondary"
            onClick={player.retry}
          >
            Retry source player
          </button>
        </div>
      )}
      <RecordingControls player={player} onControl={onControl} />
    </>
  );
}

export function VideoTimingEditor({
  source,
  media,
  onChange,
  issues,
  onInputIssues,
  initialRaw,
  onRawChange,
}: {
  source: CreatorDraftContent["source"];
  media: CreatorDraftContent["media"];
  onChange: (media: CreatorDraftContent["media"]) => void;
  issues: ValidationIssue[];
  initialRaw?: TimingState;
  onRawChange?: (raw: TimingState) => void;
  onInputIssues: (issues: ValidationIssue[]) => void;
}) {
  const player = useAuthoringVideo(source);
  const [raw, setRaw] = useState(() => initialRaw ?? createTimingState(media));
  const last = useRef(media);
  const callbacks = useRef({ onInputIssues });
  callbacks.current = { onInputIssues };
  const [rehearsal, setRehearsal] = useState<"off" | "seeking" | "playing">(
    "off",
  );
  useEffect(() => {
    const changed = timingFields.filter(
      (field) => media[field] !== last.current[field],
    );
    last.current = media;
    if (changed.length)
      setRaw((state) => ({
        ...state,
        ...Object.fromEntries(
          changed.map((field) => [field, formatTimestampInput(media[field])]),
        ),
      }));
  }, [media.startSeconds, media.decisionSeconds, media.endSeconds]);
  useEffect(() => {
    callbacks.current.onInputIssues(
      timingInputIssues(
        raw,
        source.kind === "uploaded" ? player.duration : null,
      ),
    );
  }, [raw, player.duration, source.kind]);
  useEffect(() => {
    if (
      rehearsal === "seeking" &&
      player.ready &&
      !player.seeking &&
      media.startSeconds !== null &&
      Math.abs(player.time - media.startSeconds) < 0.4
    ) {
      setRehearsal("playing");
      void player.play();
    }
    if (
      rehearsal === "playing" &&
      media.endSeconds !== null &&
      player.time >= media.endSeconds - 0.3
    ) {
      setRehearsal("off");
      player.pause();
    }
  }, [
    rehearsal,
    player.time,
    player.ready,
    player.seeking,
    media.startSeconds,
    media.endSeconds,
  ]);
  function update(next: TimingState) {
    last.current = applyTimingValues(next, media);
    setRaw(next);
    onRawChange?.(next);
    onChange(last.current);
  }
  const [proposal, setProposal] = useState<{
    field: TimingField;
    next: TimingState;
  } | null>(null);
  function markTime(field: TimingField) {
    if (!player.ready || player.seeking) return;
    player.pause();
    setRehearsal("off");
    const next = applyMarkedTime(raw, field, player.readTime());
    if (next === raw) return;
    if (raw[field].trim() && next[field] !== raw[field])
      setProposal({ field, next });
    else update(next);
  }
  const names = {
    startSeconds: "setup start",
    decisionSeconds: "decision pause",
    endSeconds: "continuation end",
  };
  const canRehearse =
    media.startSeconds !== null &&
    media.decisionSeconds !== null &&
    media.endSeconds !== null &&
    validateSegment({
      startSeconds: media.startSeconds,
      endSeconds: media.decisionSeconds,
    }) &&
    validateSegment({
      startSeconds: media.decisionSeconds,
      endSeconds: media.endSeconds,
    }) &&
    !timingInputIssues(raw, source.kind === "uploaded" ? player.duration : null)
      .length;
  return (
    <div className="video-timing-editor">
      {proposal && (
        <ConfirmationDialog
          title={`Replace ${names[proposal.field]}?`}
          description={`Change the current mark from ${raw[proposal.field]} to ${proposal.next[proposal.field]}? The other timestamps stay unchanged.`}
          onDismiss={() => setProposal(null)}
        >
          <button
            type="button"
            className="secondary-action"
            onClick={() => setProposal(null)}
          >
            Keep current mark
          </button>
          <button
            type="button"
            className="primary-action"
            onClick={() => {
              update(proposal.next);
              setProposal(null);
            }}
          >
            Replace mark
          </button>
        </ConfirmationDialog>
      )}
      {!player.hasSource && (
        <p className="quiet-note">
          Add a recording in Source to use Set and Jump. You can enter
          timestamps manually now.
        </p>
      )}
      {player.hasSource && (
        <section
          className="creator-section authoring-player"
          aria-label="Manual video timing"
        >
          <h2>Find your decision moment</h2>
          <p>
            Watch the full recording and choose each timestamp. Save before
            using the learner preview.
          </p>
          <AuthoringRecording
            player={player}
            onControl={() => setRehearsal("off")}
          />
          <div className="timing-mark-controls">
            {timingFields.map((field) => (
              <div key={field}>
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={!player.ready || player.seeking}
                  onClick={() => markTime(field)}
                >
                  Set {names[field]}
                </button>
                <button
                  type="button"
                  className="text-button"
                  disabled={
                    !player.ready ||
                    media[field] === null ||
                    issues.some(
                      (issue) =>
                        issue.path === "media." + field &&
                        issue.code === "TIMESTAMP_FORMAT",
                    )
                  }
                  onClick={() => {
                    setRehearsal("off");
                    player.pause();
                    player.seek(media[field]!);
                  }}
                >
                  Jump to {names[field]}
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            className="text-button"
            disabled={!player.ready || !canRehearse}
            onClick={() => {
              player.pause();
              player.seek(media.startSeconds!);
              setRehearsal("seeking");
            }}
          >
            Play marked range
          </button>
          <p className="quiet-note">
            Time-based seeking is approximate. Check the saved learner preview
            and listen at normal speed before publication.
          </p>
        </section>
      )}
      <TimingFields
        media={media}
        issues={issues}
        raw={raw}
        onTimeChange={(field, text) => {
          setRehearsal("off");
          update(applyTypedTime(raw, field, text));
        }}
      />
    </div>
  );
}
