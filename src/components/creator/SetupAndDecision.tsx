import { YouTubeScenarioPlayer } from "../challenge/YouTubeScenarioPlayer";
import { useState } from "react";
import { ChoiceFields } from "./DecisionFields";
import { DecisionPanel } from "../challenge/DecisionPanel";
import type { CreatorDraftContent } from "@/contracts/creator";
import {
  CREATOR_LIMITS,
  normalizeDraftContent,
  validatePublishContent,
} from "@/lib/creator/content";
import { ScenarioContext } from "../challenge/ScenarioContext";
import { ListField, TextField } from "./EditorFields";

export function SetupAndDecision({
  videoId,
  content,
  onChange,
}: {
  videoId: string;
  content: CreatorDraftContent;
  onChange: (value: CreatorDraftContent) => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [replaying, setReplaying] = useState(false);
  const preview = normalizeDraftContent(content);
  const issues = validatePublishContent(preview);
  const { media } = content;
  return (
    <div className="creator-field-grid">
      <div>
        <TextField
          autoFocus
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
          path="media.decisionAlt"
          label="Decision Point description"
          multiline
          maxLength={CREATOR_LIMITS.shortText}
          value={media.decisionAlt}
          onChange={(decisionAlt) =>
            onChange({ ...content, media: { ...media, decisionAlt } })
          }
        />
        <ListField
          path="knownFacts"
          label="Known facts"
          value={content.knownFacts}
          onChange={(knownFacts) => onChange({ ...content, knownFacts })}
          issues={issues}
          hint="One fact per line. Up to 10 facts, 300 characters each."
        />
        <ListField
          path="unknowns"
          label="Unknown information"
          value={content.unknowns}
          onChange={(unknowns) => onChange({ ...content, unknowns })}
          issues={issues}
          hint="Optional. One unknown per line. Up to 10 items, 300 characters each."
        />
        <TextField
          path="question"
          label="Decision question"
          multiline
          value={content.question}
          onChange={(question) => onChange({ ...content, question })}
        />
        <ChoiceFields
          labelsOnly
          content={content}
          issues={issues.filter((issue) => issue.code !== "REQUIRED")}
          onChange={onChange}
        />
      </div>
      <section className="decision-preview" aria-label="Player preview">
        <p className="eyebrow">Player preview</p>
        {media.startSeconds !== null && media.decisionSeconds !== null && (
          <YouTubeScenarioPlayer
            setup={{
              kind: "youtube",
              videoId,
              startSeconds: media.startSeconds,
              endSeconds: media.decisionSeconds,
              alt: media.setupAlt || "Setup",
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
            onReplay={() => setReplaying(true)}
            question={preview.question || undefined}
            options={preview.options.map(({ id, label }, index) => ({
              id,
              label: label || "Choice " + (index + 1),
            }))}
            selectedOptionId={selected}
            onSelect={setSelected}
            error={null}
            pending={false}
          />
        )}
      </section>
    </div>
  );
}
