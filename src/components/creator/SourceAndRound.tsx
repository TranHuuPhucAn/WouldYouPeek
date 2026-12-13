"use client";

import { useEffect, useState } from "react";
import { getVideoCredit } from "@/lib/client/creator-api";
import { CREATOR_LIMITS, type VideoCredit } from "@/lib/creator/content";
import type { CreationSection } from "./NewScenario";
import { PlayerNameField } from "./PlayerNameField";
import type { CreatorSourceAttribution } from "@/contracts/creator";
import { MatchFields } from "./MatchFields";
import { TextField } from "./EditorFields";

export type RoundDetails = Pick<
  CreatorSourceAttribution,
  "player" | "agent" | "map" | "matchType" | "side"
>;

export function SourceAndRound({
  details,
  setDetails,
  videoId,
  playerCredit,
  section,
  onNavigate,
}: {
  details: RoundDetails;
  setDetails: (details: RoundDetails) => void;
  videoId: string;
  playerCredit: Partial<VideoCredit>;
  section: CreationSection;
  onNavigate: (section: "source" | "marks") => void;
}) {
  const [lookup, setLookup] = useState<Partial<VideoCredit>>({});
  const [edits, setEdits] = useState<Partial<VideoCredit>>({});
  const credit = { ...playerCredit, ...lookup, ...edits };
  const [{ team, opponents }, setScore] = useState({ team: "", opponents: "" });
  const round = team && opponents ? Number(team) + Number(opponents) + 1 : null;
  useEffect(() => {
    const controller = new AbortController();
    void getVideoCredit(videoId, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setLookup(result);
      })
      .catch(() => {
        // Credit fields stay editable even when the lookup fails.
      });
    return () => controller.abort();
  }, [videoId]);

  if (section === "basic" || section === "decision") return null;
  if (section === "marks")
    return (
      <button
        type="button"
        className="text-button"
        autoFocus
        onClick={() => onNavigate("source")}
      >
        ← Back to Source and round
      </button>
    );

  return (
    <>
      <TextField
        path="source.title"
        label="Video title"
        value={credit.title ?? ""}
        onChange={(title) => setEdits({ ...edits, title })}
        maxLength={CREATOR_LIMITS.shortText}
      />
      <div className="creator-field-grid">
        <TextField
          path="source.uploader"
          label="Channel"
          value={credit.uploader ?? ""}
          onChange={(uploader) => setEdits({ ...edits, uploader })}
          maxLength={CREATOR_LIMITS.shortText}
        />
        <TextField
          path="source.publishedDate"
          label="Publication date (optional)"
          type="date"
          value={credit.publishedDate ?? ""}
          onChange={(publishedDate) => setEdits({ ...edits, publishedDate })}
          hint="Leave blank if unknown."
        />
      </div>
      <PlayerNameField
        value={details.player}
        onChange={(player) => setDetails({ ...details, player })}
      />
      <div className="creator-field-grid">
        <TextField
          path="source.agent"
          label="Agent"
          value={details.agent}
          maxLength={CREATOR_LIMITS.shortText}
          onChange={(agent) => setDetails({ ...details, agent })}
        />
        <TextField
          path="source.map"
          label="Map"
          value={details.map}
          maxLength={CREATOR_LIMITS.shortText}
          onChange={(map) => setDetails({ ...details, map })}
        />
      </div>
      <fieldset className="creator-field scenario-score">
        <legend>Current Score</legend>
        <div>
          <TeamScore
            label="Your team"
            value={team}
            onChange={(team) => setScore({ team, opponents })}
          />
          <span aria-hidden="true">–</span>
          <TeamScore
            label="Opponents"
            value={opponents}
            onChange={(opponents) => setScore({ team, opponents })}
          />
          <strong aria-live="polite">{round && `Round ${round}`}</strong>
        </div>
        {round !== null && round > CREATOR_LIMITS.maxRound && (
          <p role="alert" className="field-error">
            Check the scores. The last supported round is{" "}
            {CREATOR_LIMITS.maxRound}.
          </p>
        )}
      </fieldset>
      <div className="creator-field-grid">
        <MatchFields
          source={details}
          onChange={(changes) => setDetails({ ...details, ...changes })}
        />
      </div>
      <button
        type="button"
        className="button button-primary"
        onClick={() => onNavigate("marks")}
      >
        Next · Mark and review →
      </button>
    </>
  );
}

function TeamScore({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label>
      {label}
      <input
        inputMode="numeric"
        maxLength={2}
        value={value}
        onChange={(event) => {
          if (/^\d{0,2}$/.test(event.target.value))
            onChange(event.target.value);
        }}
      />
    </label>
  );
}
