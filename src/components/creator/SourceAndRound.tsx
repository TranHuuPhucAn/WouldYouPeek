"use client";

import { useEffect, useState } from "react";
import { getVideoCredit } from "@/lib/client/creator-api";
import { createEmptyDraft, type VideoCredit } from "@/lib/creator/content";
import { PlayerNameField } from "./PlayerNameField";
import { SelectField, TextField } from "./EditorFields";

export function SourceAndRound({
  videoId,
  playerCredit,
  marking,
  onNavigate,
}: {
  videoId: string;
  playerCredit: Partial<VideoCredit>;
  marking: boolean;
  onNavigate: (marking: boolean) => void;
}) {
  const [lookup, setLookup] = useState<Partial<VideoCredit>>({});
  const [edits, setEdits] = useState<Partial<VideoCredit>>({});
  const credit = { ...playerCredit, ...lookup, ...edits };
  const [details, setDetails] = useState(() => createEmptyDraft().source);
  const [team, setTeam] = useState("");
  const [opponents, setOpponents] = useState("");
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

  if (marking)
    return (
      <button
        type="button"
        className="text-button"
        autoFocus
        onClick={() => onNavigate(false)}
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
        maxLength={300}
      />
      <div className="creator-field-grid">
        <TextField
          path="source.uploader"
          label="Channel"
          value={credit.uploader ?? ""}
          onChange={(uploader) => setEdits({ ...edits, uploader })}
          maxLength={300}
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
          maxLength={300}
          onChange={(agent) => setDetails({ ...details, agent })}
        />
        <TextField
          path="source.map"
          label="Map"
          value={details.map}
          maxLength={300}
          onChange={(map) => setDetails({ ...details, map })}
        />
      </div>
      <fieldset className="creator-field scenario-score">
        <legend>Current Score</legend>
        <div>
          <TeamScore label="Your team" value={team} onChange={setTeam} />
          <span aria-hidden="true">–</span>
          <TeamScore
            label="Opponents"
            value={opponents}
            onChange={setOpponents}
          />
          <strong aria-live="polite">{round && `Round ${round}`}</strong>
        </div>
      </fieldset>
      <div className="creator-field-grid">
        <SelectField
          path="source.matchType"
          label="Match type"
          value={details.matchType ?? ""}
          onChange={(value) =>
            setDetails({
              ...details,
              matchType:
                value === "ranked" || value === "tournament" ? value : null,
            })
          }
          choices={[
            { value: "", label: "Choose match type" },
            { value: "ranked", label: "Ranked" },
            { value: "tournament", label: "Tournament" },
          ]}
        />
        <SelectField
          path="source.side"
          label="Player’s side"
          value={details.side ?? ""}
          onChange={(value) =>
            setDetails({
              ...details,
              side: value === "attack" || value === "defense" ? value : null,
            })
          }
          choices={[
            { value: "", label: "Choose side" },
            { value: "attack", label: "Attack" },
            { value: "defense", label: "Defense" },
          ]}
        />
      </div>
      <button
        type="button"
        className="button button-primary"
        onClick={() => onNavigate(true)}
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
