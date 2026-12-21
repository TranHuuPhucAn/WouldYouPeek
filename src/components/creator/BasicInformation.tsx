import { useLayoutEffect, useRef, useState } from "react";
import { WritingWorkspace } from "./WritingWorkspace";
import styles from "./writing.module.css";
import type { CreatorDraftContent, ValidationIssue } from "@/contracts/creator";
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
  issues,
}: {
  details: RoundDetails;
  value: BasicInfo;
  issues?: ValidationIssue[];
  onChange: (info: BasicInfo) => void;
}) {
  return (
    <WritingWorkspace>
      <div>
        <TextField
          issues={issues}
          path="title"
          label="Scenario title"
          autoFocus={!issues}
          value={value.title}
          onChange={(title) => onChange({ ...value, title })}
          maxLength={CREATOR_LIMITS.title}
        />
        <TextField
          issues={issues}
          path="topic"
          label="Training topic"
          value={value.topic}
          onChange={(topic) => onChange({ ...value, topic })}
          maxLength={CREATOR_LIMITS.topic}
        />
        <TextField
          issues={issues}
          path="context"
          label="Player-visible context"
          multiline
          value={value.context}
          onChange={(context) => onChange({ ...value, context })}
          maxLength={CREATOR_LIMITS.longProse}
        />
        <SelectField
          issues={issues}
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
      <CardPreview details={details} value={value} />
    </WritingWorkspace>
  );
}

function CardPreview({
  details,
  value,
}: {
  details: RoundDetails;
  value: BasicInfo;
}) {
  const context = useRef<HTMLParagraphElement>(null);
  const [truncated, setTruncated] = useState(false);
  useLayoutEffect(() => {
    const text = context.current;
    if (!text) return;
    const measure = () => setTruncated(text.scrollHeight > text.clientHeight);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(text);
    return () => observer.disconnect();
  }, [value.context]);

  return (
    <div className={styles.cardPreview}>
      <p className="eyebrow">Scenario Card preview</p>
      <ScenarioCardPreview
        contextRef={context}
        scenario={{
          title: value.title.trim() || "Untitled scenario",
          topic: value.topic.trim() || "Training topic",
          context: value.context.trim() || "Player-visible context",
          editorialOrigin: "creator",
          provenance: value.author,
          player: { displayName: details.player },
          source: details,
        }}
      />
      <p aria-live="polite">
        {truncated
          ? "Only the first three lines of context appear on the card. Your full text is kept."
          : "The card shows up to three lines of context."}
      </p>
    </div>
  );
}
