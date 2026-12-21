"use client";
import { useEffect, useRef } from "react";
import type {
  CreatorDraftContent,
  CreatorSourceAttribution,
  ValidationIssue,
} from "@/contracts/creator";
import { PlayerNameField } from "./PlayerNameField";
import { TextField, fieldId } from "./EditorFields";
import { MatchFields } from "./MatchFields";
import { CREATOR_LIMITS, parseYouTubeSource } from "@/lib/creator/content";
import type { DeploymentCapabilities } from "@/contracts/deployment";
export function SourceFields({
  source,
  onChange,
  issues,
  onReplace,
  roundText,
  onRound,
  capabilities = { sourceMode: "youtube-only" },
}: {
  source: CreatorDraftContent["source"];
  onChange: (source: CreatorDraftContent["source"]) => void;
  issues: ValidationIssue[];
  roundText: string;
  onRound: (raw: string) => void;
  onReplace: (url: string) => boolean;
  capabilities?: DeploymentCapabilities;
}) {
  const supportsPlayback = capabilities.sourceMode === "youtube-and-upload";
  const updateSourceField = <K extends keyof CreatorSourceAttribution>(
    key: K,
    value: (typeof source)[K],
  ) => onChange({ ...source, [key]: value });
  const uploaded = source.kind === "uploaded";
  const parsedSource = !uploaded ? parseYouTubeSource(source.url) : null;
  const acceptedUrl = useRef(!uploaded && parsedSource ? source.url : "");
  useEffect(() => {
    if (!uploaded && parsedSource) acceptedUrl.current = source.url;
  }, [uploaded, parsedSource?.videoId, !uploaded ? source.url : ""]);
  function changeYouTubeUrl(url: string) {
    if (uploaded) return;
    const next = parseYouTubeSource(url),
      old = parseYouTubeSource(acceptedUrl.current);
    if (next && next.videoId !== old?.videoId) {
      if (onReplace(url)) acceptedUrl.current = url;
      else onChange({ ...source, url: acceptedUrl.current });
    } else onChange({ ...source, url });
  }
  return (
    <fieldset className="creator-section">
      <legend>Source and round</legend>
      <p>
        Use a player’s own information. Credit the recording and enter its
        context.
      </p>
      {uploaded ? (
        <>
          <div className="form-message">
            <p id={fieldId("source.assetId")} tabIndex={-1}>
              {!source.assetId
                ? "This draft has no recording. Add a YouTube link to continue."
                : supportsPlayback
                  ? "This draft uses your saved uploaded recording."
                  : "This draft uses an uploaded recording. This site supports YouTube links only. Replace the source to continue."}
            </p>
            <button
              id={fieldId("source.kind")}
              type="button"
              className="button button-secondary"
              onClick={() => onReplace("")}
            >
              Replace with YouTube link
            </button>
          </div>
          {supportsPlayback && (
            <TextField
              path="source.creditUrl"
              label="Original source credit URL (optional)"
              value={source.creditUrl}
              onChange={(creditUrl) => onChange({ ...source, creditUrl })}
              maxLength={2048}
              issues={issues}
              hint="An optional original source link. Learners receive protected playback separately."
            />
          )}
        </>
      ) : (
        <>
          <TextField
            path="source.url"
            label="YouTube URL"
            value={source.url}
            onChange={changeYouTubeUrl}
            maxLength={2048}
            issues={issues}
            placeholder="https://www.youtube.com/watch?v=…"
            hint="YouTube watch or youtu.be link. Mark or enter timestamps in Timing."
          />
          {source.url.trim() && (
            <p className="quiet-note" role="status">
              {parsedSource
                ? "Recognized YouTube link. Source credit remains yours to check."
                : "This link is not supported for publication. You can still save the draft and replace it later."}
            </p>
          )}
        </>
      )}
      <div className="creator-field-grid">
        <PlayerNameField
          value={source.player}
          onChange={(value) => updateSourceField("player", value)}
          issues={issues}
        />
        {(
          [
            ["title", "Source video title"],
            ["uploader", "Channel / uploader"],
            ["map", "Map"],
            ["agent", "Agent"],
            ["score", "Current Score"],
          ] as const
        ).map(([key, label]) => (
          <TextField
            key={key}
            path={`source.${key}`}
            label={label}
            value={source[key]}
            onChange={(value) => updateSourceField(key, value)}
            maxLength={CREATOR_LIMITS.shortText}
            issues={issues}
            placeholder={key === "score" ? "5-5" : undefined}
          />
        ))}
        <MatchFields
          source={source}
          onChange={(changes) => onChange({ ...source, ...changes })}
          issues={issues}
        />
        <TextField
          path="source.round"
          label="Round number"
          value={roundText}
          onChange={onRound}
          maxLength={3}
          hint="Editing a complete score updates the round. You can also enter it manually."
          issues={issues}
        />
        <TextField
          path="source.publishedDate"
          label="Source date (optional)"
          value={source.publishedDate}
          onChange={(value) => updateSourceField("publishedDate", value)}
          maxLength={10}
          placeholder="YYYY-MM-DD"
          hint="Enter YYYY-MM-DD or leave blank."
          issues={issues}
        />
        <TextField
          path="source.dateNote"
          label="Source date note (optional)"
          value={source.dateNote}
          onChange={(value) => updateSourceField("dateNote", value)}
          maxLength={CREATOR_LIMITS.shortText}
          issues={issues}
        />
      </div>
    </fieldset>
  );
}
