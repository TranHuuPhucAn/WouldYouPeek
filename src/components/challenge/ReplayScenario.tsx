"use client";

import { useScenarioReplay } from "@/hooks/use-scenario-replay";

export function ReplayScenario({
  viewerId,
  sessionId,
  scenarioId,
  revision,
  disabled,
}: {
  viewerId: string;
  sessionId: string;
  scenarioId: string;
  revision: number;
  disabled: boolean;
}) {
  const { replay, pending, error } = useScenarioReplay(viewerId, scenarioId, {
    id: sessionId,
    revision,
  });

  return (
    <div>
      <button
        className="button button-secondary"
        disabled={disabled || pending}
        onClick={() => void replay()}
      >
        {pending ? "Opening Setup…" : "Replay Scenario"}
      </button>
      <p className="quiet-note">
        Start from Setup and clear this Scenario’s saved choice.
      </p>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
