"use client";

import { useState } from "react";
import type { SessionSnapshot } from "@/contracts/session";

export function ScenarioCollision({
  snapshot,
  viewerId,
}: {
  snapshot: SessionSnapshot;
  viewerId: string;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const owner = snapshot.scenarioOwner;
  async function resolve(action: "resume" | "restart" | "continue") {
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
      <h1>{snapshot.items[snapshot.currentIndex!].challenge.title}</h1>
      {owner ? (
        <>
          <p>
            This Scenario is active in {owner.title}. Resume your saved attempt
            there, or restart here and clear its saved choice.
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
            onClick={() => resolve("restart")}
          >
            Restart
          </button>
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
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
