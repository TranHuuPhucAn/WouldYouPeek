"use client";

import { useRef, useState } from "react";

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
  const requestId = useRef<string | null>(null);
  const running = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function replay() {
    if (running.current) return;
    running.current = true;
    setPending(true);
    setError("");
    requestId.current ??= crypto.randomUUID();
    try {
      const { replayItem } = await import("@/app/library/replay-action");
      const result = await replayItem(
        viewerId,
        "scenario",
        scenarioId,
        requestId.current,
        { id: sessionId, revision },
      );
      if ("sessionId" in result) {
        window.location.assign(`/play/${result.sessionId}`);
        return;
      }
      requestId.current = null;
      setError(
        "error" in result
          ? result.error
          : "Your session changed. Reload to see your current progress.",
      );
    } catch {
      setError(
        "Couldn’t confirm the replay. Select Replay Scenario again to retry.",
      );
    }
    running.current = false;
    setPending(false);
  }

  return (
    <div>
      <button
        className="button button-secondary"
        disabled={disabled || pending}
        onClick={replay}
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
