import { useState } from "react";
import type { CreatorDraftContent } from "@/contracts/creator";
import { CREATOR_LIMITS } from "@/lib/creator/content";
import { ScenarioCardPreview } from "../library/ScenarioCard";
import { SelectField, TextField } from "./EditorFields";
import type { RoundDetails } from "./SourceAndRound";

export type BasicInfo = Pick<
  CreatorDraftContent,
  "title" | "topic" | "context"
> &
  Pick<CreatorDraftContent["analysis"], "author">;

export function BasicInformation({
  details,
  value,
  onChange,
}: {
  details: RoundDetails;
  value: BasicInfo;
  onChange: (info: BasicInfo) => void;
}) {
  const [preview, setPreview] = useState(value);
  return (
    <div className="creator-field-grid">
      <div onBlur={() => setPreview(value)}>
        <TextField
          path="title"
          label="Scenario title"
          autoFocus
          value={value.title}
          onChange={(title) => onChange({ ...value, title })}
          maxLength={CREATOR_LIMITS.title}
        />
        <TextField
          path="topic"
          label="Training topic"
          value={value.topic}
          onChange={(topic) => onChange({ ...value, topic })}
          maxLength={CREATOR_LIMITS.topic}
        />
        <TextField
          path="context"
          label="Player-visible context"
          multiline
          value={value.context}
          onChange={(context) => onChange({ ...value, context })}
          maxLength={CREATOR_LIMITS.longProse}
        />
        <SelectField
          path="analysis.author"
          label="Analysis authorship"
          value={value.author}
          onChange={(author) => {
            if (author === "creator" || author === "ai-assisted")
              onChange({ ...value, author });
          }}
          choices={[
            { value: "creator", label: "Written by me" },
            { value: "ai-assisted", label: "AI-assisted, reviewed by me" },
          ]}
        />
      </div>
      <div aria-live="polite">
        <p className="eyebrow">Scenario Card preview</p>
        <ScenarioCardPreview
          scenario={{
            title: preview.title.trim() || "Untitled scenario",
            topic: preview.topic.trim() || "Training topic",
            context: preview.context.trim() || "Player-visible context",
            editorialOrigin: "creator",
            provenance: preview.author,
            player: { displayName: details.player },
            source: details,
          }}
        />
      </div>
    </div>
  );
}
