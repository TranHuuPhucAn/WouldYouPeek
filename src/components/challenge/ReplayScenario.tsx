"use client";

import { useScenarioReplay } from "@/hooks/use-scenario-replay";

const replayWarning = "Clears saved choice";

export function ReplayScenario({
  viewerId,
  sessionId,
  scenarioId,
  title,
  revision,
  disabled,
  compact = false,
}: {
  viewerId: string;
  sessionId: string;
  scenarioId: string;
  title: string;
  revision: number;
  disabled: boolean;
  compact?: boolean;
}) {
  const { replay, pending, error, dialog } = useScenarioReplay(
    viewerId,
    scenarioId,
    title,
    {
      id: sessionId,
      revision,
    },
  );

  return (
    <div>
      <button
        className={
          compact ? "text-button replay-compact" : "button button-secondary"
        }
        aria-description={compact ? replayWarning : undefined}
        disabled={disabled || pending}
        onClick={() => void replay()}
      >
        {pending ? "Opening Setup…" : "Replay Scenario"}
        {compact && <small aria-hidden="true">{replayWarning}</small>}
      </button>
      {!compact && (
        <p className="quiet-note">
          Start from Setup and clear this Scenario’s saved choice.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {dialog}
    </div>
  );
}
