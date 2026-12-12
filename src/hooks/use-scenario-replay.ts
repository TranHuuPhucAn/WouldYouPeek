"use client";
import { useRef, useState } from "react";
import type { ReplayConfirmation } from "@/contracts/library";
import type {
  ReplacementConfirmation,
  SessionSummary,
} from "@/contracts/session";
import { replayScenario } from "@/lib/client/library-api";

export function useScenarioReplay(
  viewerId: string,
  scenarioId: string,
  active?: ReplayConfirmation,
) {
  const [oldest, setOldest] = useState<SessionSummary>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const running = useRef(false);
  const command = useRef<{
    id: string;
    replacement?: ReplacementConfirmation;
  } | null>(null);
  function dismiss() {
    command.current = null;
    setOldest(undefined);
  }
  async function replay(replacement?: ReplacementConfirmation) {
    if (running.current) return;
    running.current = true;
    setPending(true);
    setError("");
    setOldest(undefined);
    command.current ??= { id: crypto.randomUUID() };
    if (replacement) command.current.replacement = replacement;
    try {
      const result = await replayScenario(
        viewerId,
        scenarioId,
        command.current.id,
        active,
        command.current.replacement,
      );
      if ("sessionId" in result) {
        window.location.assign(`/play/${result.sessionId}`);
        return;
      }
      if ("oldest" in result) setOldest(result.oldest);
      else {
        command.current = null;
        setError(
          "error" in result
            ? result.error
            : "Your session changed. Reload to see your current progress.",
        );
      }
    } catch {
      setError(
        "Couldn’t confirm the replay. Select Replay Scenario again to retry.",
      );
    }
    running.current = false;
    setPending(false);
  }
  return { replay, dismiss, pending, error, oldest };
}
