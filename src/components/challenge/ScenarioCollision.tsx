"use client";

import { useState } from "react";
import { ConfirmationDialog } from "@/components/ConfirmationDialog";
import type { SessionSnapshot } from "@/contracts/session";

export function ScenarioCollision({
  snapshot,
  viewerId,
}: {
  snapshot: SessionSnapshot;
  viewerId: string;
}) {
  const [pending, setPending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const owner = snapshot.scenarioOwner;
  const title = snapshot.items[snapshot.currentIndex!].challenge.title;
  async function resolve(action: "resume" | "restart" | "continue") {
    setConfirming(false);
    setError("");
    setPending(true);
    try {
      const { resolveScenario } =
        await import("@/app/play/resolve-scenario-action");
      const destination = await resolveScenario(
        viewerId,
        snapshot.id,
        snapshot.revision,
        owner ? { id: owner.id, revision: owner.revision } : null,
        action,
      );
      if (destination) window.location.assign(`/play/${destination}`);
      else window.location.reload();
    } catch {
      setError(
        "Couldn’t confirm your selection. Reload to see your saved progress.",
      );
      setPending(false);
    }
  }
  return (
    <section className="status-panel">
      <span className="eyebrow">
        {snapshot.title} · Scenario {snapshot.currentIndex! + 1} of{" "}
        {snapshot.items.length}
      </span>
      <h1>{title}</h1>
      {owner ? (
        <>
          <p>
            This Scenario is active in {owner.title}. Resume your saved attempt
            there, or restart here.
          </p>
          <button
            className="button button-primary"
            disabled={pending}
            onClick={() => resolve("resume")}
          >
            Resume
          </button>
          <button
            className="button button-secondary"
            disabled={pending}
            onClick={() => setConfirming(true)}
          >
            Restart
          </button>
          {confirming && (
            <ConfirmationDialog
              title="Restart in this Playlist?"
              description={
                <p>
                  Restarting “{title}” here will replace your attempt in “
                  {owner.title}” and{" "}
                  <strong>permanently clear any saved choice</strong> for that
                  Scenario. If that attempt is in a Playlist, it will wait here
                  with earlier decisions saved.
                </p>
              }
              onDismiss={() => setConfirming(false)}
            >
              <button
                type="button"
                className="secondary-action"
                onClick={() => setConfirming(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="primary-action"
                onClick={() => resolve("restart")}
              >
                Restart here
              </button>
            </ConfirmationDialog>
          )}
        </>
      ) : (
        <>
          <p>This Scenario is available to play here.</p>
          <button
            className="button button-primary"
            disabled={pending}
            onClick={() => resolve("continue")}
          >
            Continue
          </button>
        </>
      )}
      {pending && <p role="status">Opening Scenario…</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
