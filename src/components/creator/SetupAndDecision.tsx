import {
  WritingWorkspace,
  previewAccess,
  type PreviewRecording,
} from "./WritingWorkspace";
import { ScenarioPlayback } from "../challenge/ScenarioPlayback";
import { useRef, useState } from "react";
import { choiceLabel, ChoiceFields, SituationFields } from "./DecisionFields";
import { DecisionPanel } from "../challenge/DecisionPanel";
import type { CreatorDraftContent, ValidationIssue } from "@/contracts/creator";
import {
  CREATOR_LIMITS,
  normalizeDraftContent,
  validatePublishContent,
} from "@/lib/creator/content";
import { ScenarioContext } from "../challenge/ScenarioContext";
import { TextField } from "./EditorFields";

export function SetupAndDecision({
  recording,
  previewIssue,
  content,
  onChange,
  selected,
  onSelect,
  savedIssues,
}: {
  savedIssues?: ValidationIssue[];
  selected: string | null;
  onSelect: (id: string) => void;
  recording: PreviewRecording | null;
  previewIssue?: string;
  content: CreatorDraftContent;
  onChange: (value: CreatorDraftContent) => void;
}) {
  const playerPreview = useRef<HTMLElement>(null);
  const [replaying, setReplaying] = useState(false);
  const preview = normalizeDraftContent(content);
  const issues =
    savedIssues ??
    validatePublishContent(preview).filter(
      (issue) => issue.code !== "REQUIRED" || issue.path === "knownFacts",
    );
  const { media } = content;
  return (
    <WritingWorkspace stopReplay={() => setReplaying(false)}>
      <div>
        <TextField
          autoFocus={!savedIssues}
          issues={issues}
          path="media.setupAlt"
          label="Setup description"
          multiline
          maxLength={CREATOR_LIMITS.shortText}
          value={media.setupAlt}
          onChange={(setupAlt) =>
            onChange({ ...content, media: { ...media, setupAlt } })
          }
        />
        <TextField
          issues={issues}
          path="media.decisionAlt"
          label="Decision Point description"
          multiline
          maxLength={CREATOR_LIMITS.shortText}
          value={media.decisionAlt}
          onChange={(decisionAlt) =>
            onChange({ ...content, media: { ...media, decisionAlt } })
          }
        />
        <SituationFields
          creating={!savedIssues}
          content={content}
          onChange={onChange}
          issues={issues}
        />
        <ChoiceFields
          mode="labels"
          content={content}
          issues={issues}
          onChange={onChange}
        />
      </div>
      {!recording || previewIssue ? (
        <p role="status">{previewIssue}</p>
      ) : (
        <section
          ref={playerPreview}
          tabIndex={-1}
          className="decision-preview"
          aria-label="Player preview"
        >
          <p className="eyebrow">Player preview</p>
          {media.startSeconds !== null && media.decisionSeconds !== null && (
            <ScenarioPlayback
              context={previewAccess(recording)}
              playbackKey="decision-preview"
              analysisVisible={false}
              onReadAnalysis={() => {}}
              onPlaybackEvent={() => {}}
              challenge={{
                decision: {
                  kind: "paused-video",
                  atSeconds: media.decisionSeconds,
                  alt: media.decisionAlt,
                },
                setup: {
                  ...recording,
                  startSeconds: media.startSeconds,
                  endSeconds: media.decisionSeconds,
                  alt: media.setupAlt || "Setup",
                },
              }}
              mode={replaying ? "setup" : "decision"}
              autoplay={replaying}
              onComplete={() => setReplaying(false)}
            />
          )}
          <p>{media.setupAlt}</p>
          <p>{media.decisionAlt}</p>
          <ScenarioContext
            challenge={{
              context: preview.context,
              knownFacts: preview.knownFacts,
              unknowns: preview.unknowns,
            }}
          />
          {!replaying && (
            <DecisionPanel
              onReplay={() => {
                const panel = playerPreview.current;
                if (panel) {
                  panel.scrollTop = 0;
                  panel.focus({ preventScroll: true });
                  panel.scrollIntoView?.({ block: "start" });
                }
                setReplaying(true);
              }}
              question={preview.question || undefined}
              options={preview.options.map(({ id, label }, index) => ({
                id,
                label: choiceLabel(label, index),
              }))}
              selectedOptionId={selected}
              onSelect={onSelect}
              error={null}
              pending={false}
            />
          )}
        </section>
      )}
    </WritingWorkspace>
  );
}
