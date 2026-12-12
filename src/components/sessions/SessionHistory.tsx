"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import type { HistoryScenario, ScenarioHistory } from "@/contracts/history";
import type {
  ReplacementConfirmation,
  SessionSummary,
} from "@/contracts/session";
import { replayHistoryScenario } from "@/lib/client/library-api";
import { LibraryCardCrosshair } from "@/components/library/LibraryCardCrosshair";
import styles from "@/components/library/LibraryCard.module.css";
import { ReplacementDialog } from "./ReplacementDialog";

function HistoryCard({
  item,
  viewerId,
}: {
  item: HistoryScenario;
  viewerId: string;
}) {
  const [oldest, setOldest] = useState<SessionSummary>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const requestId = useRef<string | null>(null);
  const replacement = useRef<ReplacementConfirmation | undefined>(undefined);
  async function replay() {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError("");
    setOldest(undefined);
    requestId.current ??= crypto.randomUUID();
    try {
      const result = await replayHistoryScenario(
        viewerId,
        item,
        requestId.current,
        replacement.current,
      );
      if ("sessionId" in result) {
        window.location.assign(`/play/${result.sessionId}`);
        return;
      }
      if ("oldest" in result) setOldest(result.oldest);
      else {
        requestId.current = null;
        replacement.current = undefined;
        setError(
          "error" in result
            ? result.error
            : "Your active session changed. Reload History to see your current progress.",
        );
      }
    } catch {
      setError(
        "Couldn’t confirm the replay. Select Replay scenario again to retry.",
      );
    }
    busy.current = false;
    setPending(false);
  }
  const label = item.completed ? "Replay scenario" : "Resume scenario";
  return (
    <article className={styles.container}>
      <div className={styles.card}>
        <LibraryCardCrosshair />
        <p className={styles.kicker}>Scenario · {item.topic}</p>
        <h3>{item.title}</h3>
        <p className={styles.meta}>{item.players}</p>
        <p className={styles.context}>{item.context}</p>
        <div className={styles.footer}>
          <time className={styles.credit} dateTime={item.accessedAt}>
            {new Date(item.accessedAt).toLocaleDateString("en", {
              dateStyle: "medium",
              timeZone: "UTC",
            })}
          </time>
          {item.completed ? (
            <button
              className={styles.historyAction}
              aria-label={`${label} · ${item.title}`}
              disabled={pending}
              onClick={replay}
            >
              {pending ? "Opening Setup…" : label + " →"}
            </button>
          ) : (
            <Link
              className={styles.historyAction}
              aria-label={`${label} · ${item.title}`}
              href={`/play/${item.sessionId}`}
            >
              {label} →
            </Link>
          )}
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {oldest && (
        <ReplacementDialog
          session={oldest}
          onDismiss={() => {
            setOldest(undefined);
            requestId.current = null;
            replacement.current = undefined;
          }}
          onContinue={(remember) => {
            replacement.current = {
              replaceSessionId: oldest.id,
              rememberReplacement: remember,
            };
            void replay();
          }}
        />
      )}
    </article>
  );
}

export function SessionHistory({
  runs,
  hasSessions,
  scenarios,
  viewerId,
}: ScenarioHistory & { viewerId: string }) {
  if (!hasSessions)
    return (
      <section className="surface-card">
        <h2>Your first session starts here.</h2>
        <p>Saved decisions and completed debriefs will appear here.</p>
        <Link href="/library" className="button button-primary">
          Browse scenarios →
        </Link>
      </section>
    );
  return (
    <>
      {["In progress", "Completed"].map((status) => {
        const playlists = runs.filter(
          (run) => (run.status === "completed") === (status === "Completed"),
        );
        const items = scenarios.filter(
          (item) => item.completed === (status === "Completed"),
        );
        return (
          <section key={status} aria-label={status} className="history-group">
            <h2>{status}</h2>
            <h3>Scenarios</h3>
            {items.length ? (
              <div className="history-cards">
                {items.map((item) => (
                  <HistoryCard
                    key={item.scenarioId}
                    item={item}
                    viewerId={viewerId}
                  />
                ))}
              </div>
            ) : (
              <p>No scenarios {status.toLowerCase()}.</p>
            )}
            <h3>Playlists</h3>
            {playlists.length ? (
              <div className="history-cards">
                {playlists.map((run) => (
                  <article key={run.id} className={styles.container}>
                    <Link
                      href={`/play/${run.id}`}
                      className={styles.card}
                      aria-label={`${run.status === "completed" ? "Review session" : "Resume session"} · ${run.title}`}
                    >
                      <LibraryCardCrosshair />
                      <p className={styles.kicker}>
                        {run.playlist ? "Playlist" : "Demo"}
                      </p>
                      <h3>{run.title}</h3>
                      {run.playlist && (
                        <p className={styles.meta}>
                          Playlist by {run.playlist.credit.displayName} ·{" "}
                          {run.playlist.players
                            .map((p) => p.displayName)
                            .join(", ")}
                        </p>
                      )}
                      <p className={styles.context}>
                        {run.answeredCount} of {run.totalCount} decisions saved
                      </p>
                      <div className={styles.footer}>
                        <span className={styles.action}>
                          {run.status === "completed"
                            ? "Review session"
                            : "Resume session"}{" "}
                          →
                        </span>
                      </div>
                    </Link>
                  </article>
                ))}
              </div>
            ) : (
              <p>No playlists {status.toLowerCase()}.</p>
            )}
          </section>
        );
      })}
    </>
  );
}
