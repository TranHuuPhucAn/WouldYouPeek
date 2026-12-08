"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { replayScenario } from "@/app/library/replay-action";
import type {
  ReplayScenario,
  ReplayResult,
  ReplayConfirmation,
} from "@/contracts/library";

export function ReplayScenarios({
  scenarios,
  viewerId,
}: {
  scenarios: ReplayScenario[];
  viewerId: string;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<string>();
  const [result, setResult] = useState<ReplayResult>();
  const [pending, setPending] = useState(false);
  const running = useRef(false);
  const command = useRef<{
    scenarioId: string;
    confirmation?: ReplayConfirmation;
    requestId: string;
  } | null>(null);

  async function start(id: string, confirmation?: ReplayConfirmation) {
    if (running.current) return;
    running.current = true;
    setPending(true);
    setSelected(id);
    setResult(undefined);
    if (!command.current || command.current.scenarioId !== id || confirmation)
      command.current = {
        scenarioId: id,
        confirmation,
        requestId: crypto.randomUUID(),
      };
    try {
      const response = await replayScenario(
        viewerId,
        id,
        command.current.requestId,
        command.current.confirmation,
      );
      command.current = null;
      if ("sessionId" in response) router.push(`/play/${response.sessionId}`);
      else setResult(response);
    } catch {
      setResult({
        error: "Couldn’t confirm the replay. Select Replay again to retry.",
      });
    } finally {
      running.current = false;
      setPending(false);
    }
  }
  return (
    <section className="player-library" aria-labelledby="replay-heading">
      <h2 id="replay-heading" className="library-filter-heading">
        Replay a Scenario
      </h2>
      {scenarios.map((scenario) => (
        <article className="surface-card" key={scenario.id}>
          <span className="eyebrow">Scenario</span>
          <button
            className="button button-secondary"
            disabled={pending}
            onClick={() => void start(scenario.id)}
          >
            Replay {scenario.title}
          </button>
          {selected === scenario.id &&
            (pending ? (
              <p role="status">Opening replay…</p>
            ) : (
              result &&
              ("active" in result ? (
                <>
                  <p>
                    {result.active.title} is in progress.{" "}
                    {result.active.fullyAnswered
                      ? "Every choice is saved. Finishing this session marks it complete in History."
                      : "Ending it keeps your saved choices in History."}
                  </p>
                  <div className="card-actions">
                    <Link href={`/play/${result.active.id}`}>
                      Resume current session
                    </Link>
                    <button
                      className="button button-primary"
                      onClick={() =>
                        void start(scenario.id, {
                          id: result.active.id,
                          revision: result.active.revision,
                        })
                      }
                    >
                      {result.active.fullyAnswered
                        ? "Finish session and replay"
                        : "End session and replay"}
                    </button>
                    <button
                      className="text-button"
                      onClick={() => setResult(undefined)}
                    >
                      Cancel
                    </button>
                  </div>
                </>
              ) : (
                "error" in result && <p role="alert">{result.error}</p>
              ))
            ))}
        </article>
      ))}
    </section>
  );
}
