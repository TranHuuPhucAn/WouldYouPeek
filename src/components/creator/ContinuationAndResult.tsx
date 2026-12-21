import {
  WritingWorkspace,
  previewAccess,
  type PreviewRecording,
} from "./WritingWorkspace";
import type { CreatorDraftContent, ValidationIssue } from "@/contracts/creator";
import {
  CREATOR_LIMITS,
  normalizeDraftContent,
  validatePublishContent,
} from "@/lib/creator/content";
import { choiceLabel } from "./DecisionFields";
import { AnalysisFields } from "./AnalysisFields";
import { useState, useRef, useEffect } from "react";
import { ScenarioStage } from "../challenge/ScenarioStage";
import { ScenarioPlayback } from "../challenge/ScenarioPlayback";
import { hasConfirmedMarks } from "./MarkAndReview";
import { ResultsPanel } from "../challenge/ResultsPanel";
import { FeedbackPanel } from "../challenge/FeedbackPanel";
import { SelectField, TextField } from "./EditorFields";

export function ContinuationAndResult({
  content,
  onChange,
  selected,
  onSelect,
  recording,
  previewIssue,
  player,
  savedIssues,
}: {
  content: CreatorDraftContent;
  onChange: (content: CreatorDraftContent) => void;
  selected: string | null;
  onSelect: (id: string) => void;
  recording: PreviewRecording | null;
  previewIssue?: string;
  savedIssues?: ValidationIssue[];
  player: string;
}) {
  const sample =
    content.options.find((option) => option.id === selected)?.id ??
    content.options[0]?.id;
  const [phase, setPhase] = useState<"results" | "playing" | "debrief">(
    "results",
  );
  const [attempt, setAttempt] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const debrief = phase === "debrief";
  const playing = phase === "playing";
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (debrief) {
      heading.current?.focus();
      heading.current?.scrollIntoView?.({ block: "start" });
    }
  }, [debrief]);
  const preview = normalizeDraftContent(content);
  const media = preview.media;

  const issues =
    savedIssues ??
    validatePublishContent(preview).filter(
      (issue) => issue.code !== "REQUIRED",
    );
  const options = preview.options.map((option, index) => ({
    ...option,
    label: choiceLabel(option.label, index),
  }));
  const observed = preview.observedAction.optionId;
  const answer = {
    selectedOptionId: sample,
    selectedAssessment:
      options.find((o) => o.id === sample)?.assessment ?? null,
    optionFeedback: options.map(({ id, ...feedback }) => ({
      ...feedback,
      optionId: id,
    })),
    recommendedOptionIds: options
      .filter((o) => o.assessment === "recommended")
      .map((o) => o.id),
    observedAction: observed
      ? { optionId: observed, description: preview.observedAction.description }
      : undefined,
    matchesPro: sample === observed,
    analysis: {
      ...preview.analysis,
      notice: "The player’s intent and missing context remain uncertain.",
    },
    takeaway: preview.takeaway,
    outcomeText: preview.outcomeText,
  };
  return (
    <WritingWorkspace
      stopReplay={() => {
        if (playing) setPhase("results");
      }}
    >
      <div className="continuation-fields">
        <TextField
          autoFocus={!savedIssues}
          issues={issues}
          multiline
          path="media.revealAlt"
          label="Continuation description"
          maxLength={CREATOR_LIMITS.shortText}
          value={content.media.revealAlt}
          onChange={(revealAlt) =>
            onChange({ ...content, media: { ...content.media, revealAlt } })
          }
        />
        <AnalysisFields
          creating
          content={content}
          onChange={onChange}
          issues={issues}
        />
      </div>
      {recording && !previewIssue && hasConfirmedMarks(media) && sample ? (
        <section className="decision-preview" aria-label="Results preview">
          <p className="eyebrow">Player preview · local only</p>
          <SelectField
            path="sample"
            label="Sample Locked Choice"
            choices={options.map(({ id, label }) => ({ value: id, label }))}
            value={sample}
            onChange={onSelect}
          />
          <div hidden={debrief}>
            <ScenarioStage
              stageRef={stage}
              source={recording.kind}
              onReplay={() => {
                stage.current?.scrollIntoView?.({ block: "start" });
                setAttempt((n) => n + 1);
                setPhase("playing");
              }}
              results={
                !playing && (
                  <ResultsPanel
                    options={options}
                    answer={answer}
                    onContinue={() => setPhase("debrief")}
                  />
                )
              }
            >
              <ScenarioPlayback
                context={previewAccess(recording)}
                challenge={{
                  setup: {
                    ...recording,
                    startSeconds: media.startSeconds,
                    endSeconds: media.decisionSeconds,
                    alt: media.setupAlt,
                  },
                  decision: {
                    kind: "paused-video",
                    atSeconds: media.decisionSeconds,
                    alt: media.decisionAlt,
                  },
                }}
                answer={{
                  reveal: {
                    ...recording,
                    startSeconds: media.decisionSeconds,
                    endSeconds: media.endSeconds,
                    alt: media.revealAlt,
                  },
                }}
                mode="reveal"
                analysisVisible={false}
                showingResults={!playing}
                hidePlayButton={!playing}
                playbackKey={String(attempt)}
                autoplay={playing}
                onPlaybackEvent={(event) => {
                  if (
                    event.type === "complete" &&
                    event.playbackKey === String(attempt)
                  )
                    setPhase("results");
                }}
                onReadAnalysis={() => setPhase("debrief")}
              />
            </ScenarioStage>
            {playing && (
              <button
                className="text-button"
                type="button"
                onClick={() => setPhase("results")}
              >
                Skip to results
              </button>
            )}
            <p>{media.revealAlt}</p>
          </div>
          {debrief && (
            <>
              <button
                type="button"
                className="text-button"
                onClick={() => setPhase("results")}
              >
                ← Back to Results
              </button>
              <FeedbackPanel
                challenge={{
                  options,
                  mediaStatus: "ready",
                  source: { player: player || "the pro" },
                }}
                answer={answer}
                headingRef={heading}
                expandOptions
              />
            </>
          )}
        </section>
      ) : (
        <p role="status">
          {previewIssue ?? "Add a choice in Decision to preview Results."}
        </p>
      )}
    </WritingWorkspace>
  );
}
