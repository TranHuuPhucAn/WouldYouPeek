"use client";
import { useRef, useState } from "react";
import type { ReplayConfirmation } from "@/contracts/library";
import type {
  ReplacementConfirmation,
  SessionSummary,
} from "@/contracts/session";
import { replayScenario } from "@/lib/client/library-api";
import { ConfirmationDialog } from "@/components/ConfirmationDialog";
import { ReplacementDialog } from "@/components/sessions/ReplacementDialog";

export function useScenarioReplay(
  viewerId: string,
  scenarioId: string,
  title: string,
  active?: ReplayConfirmation,
) {
  const [confirming, setConfirming] = useState(false);
  const [oldest, setOldest] = useState<SessionSummary>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const running = useRef(false);
  const opener = useRef<Element | null>(null);
  const command = useRef<{
    id: string;
    replacement?: ReplacementConfirmation;
  } | null>(null);
  function dismiss() {
    command.current = null;
    setConfirming(false);
    setOldest(undefined);
  }
  async function start(replacement?: ReplacementConfirmation) {
    if (running.current) return;
    setConfirming(false);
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
  function replay() {
    opener.current = document.activeElement;
    if (active) setConfirming(true);
    else void start();
  }
  const dialog = confirming ? (
    <ConfirmationDialog
      title="Clear your saved choice?"
      description={
        <p>
          Replaying “{title}” will{" "}
          <strong>permanently clear your saved choice</strong> for this attempt
          and restart Setup. Earlier decisions stay saved.
        </p>
      }
      onDismiss={dismiss}
    >
      <button type="button" className="secondary-action" onClick={dismiss}>
        Cancel
      </button>
      <button
        type="button"
        className="primary-action"
        onClick={() => void start()}
      >
        Clear choice and replay
      </button>
    </ConfirmationDialog>
  ) : oldest ? (
    <ReplacementDialog
      session={oldest}
      returnFocus={opener.current}
      onDismiss={dismiss}
      onContinue={(remember) =>
        void start({
          replaceSessionId: oldest.id,
          rememberReplacement: remember,
        })
      }
    />
  ) : null;
  return { replay, pending, error, dialog };
}
