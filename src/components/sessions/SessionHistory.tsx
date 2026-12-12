"use client";
import { usePlaylistReplay } from "@/components/library/usePlaylistReplay";
import type { PlaylistReplayAction } from "@/components/library/PlaylistCard";
import { compareSessionDates } from "@/lib/session/compare-session-dates";
import type { SessionSummary } from "@/contracts/session";
import Link from "next/link";

import type { HistoryScenario, ScenarioHistory } from "@/contracts/history";
import { useScenarioReplay } from "@/hooks/use-scenario-replay";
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
  const { replay, pending, error, oldest, dismiss } = useScenarioReplay(
    viewerId,
    item.scenarioId,
    item.active ?? undefined,
  );
  const canReplay = item.completed && item.replayAvailable;
  const label = item.completed
    ? canReplay
      ? "Replay scenario"
      : "Review saved decision"
    : "Resume scenario";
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
          {canReplay ? (
            <button
              className={styles.historyAction}
              aria-label={`${label} · ${item.title}`}
              disabled={pending}
              onClick={() => void replay()}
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
          onDismiss={dismiss}
          onContinue={(remember) =>
            void replay({
              replaceSessionId: oldest.id,
              rememberReplacement: remember,
            })
          }
        />
      )}
    </article>
  );
}

function latestEligibleRuns(runs: SessionSummary[]) {
  const latest = new Map<string, SessionSummary>();
  for (const run of runs) {
    if (run.target.kind !== "playlist" || run.status === "ended") continue;
    const previous = latest.get(run.target.playlistId);
    const order = previous
      ? compareSessionDates(run.createdAt, previous.createdAt)
      : 1;
    if (order > 0 || (previous && order === 0 && run.id > previous.id))
      latest.set(run.target.playlistId, run);
  }
  return runs.filter(
    (run) =>
      run.status !== "ended" &&
      (run.target.kind !== "playlist" ||
        latest.get(run.target.playlistId) === run),
  );
}

function RunCard({
  run,
  replay,
}: {
  run: SessionSummary;
  replay?: PlaylistReplayAction;
}) {
  const label = replay
    ? "Replay playlist"
    : run.target.kind === "playlist"
      ? "Resume playlist"
      : run.status === "completed"
        ? "Review session"
        : "Resume session";
  return (
    <article className={styles.container}>
      <div className={styles.card}>
        <LibraryCardCrosshair />
        <p className={styles.kicker}>
          {run.target.kind === "playlist" ? "Playlist" : "Demo"}
        </p>
        <h3>{run.title}</h3>
        {run.playlist && (
          <p className={styles.meta}>
            Playlist by {run.playlist.credit.displayName} ·{" "}
            {run.playlist.players.map((p) => p.displayName).join(", ")}
          </p>
        )}
        <p className={styles.context}>
          {run.answeredCount} of {run.totalCount} decisions saved
        </p>
        <div className={styles.footer}>
          {replay ? (
            <button
              className={styles.historyAction}
              aria-label={label + " · " + run.title}
              onClick={replay.onReplay}
              disabled={replay.pending}
            >
              {label} →
            </button>
          ) : (
            <Link
              className={styles.historyAction}
              href={`/play/${run.id}`}
              aria-label={label + " · " + run.title}
            >
              {label} →
            </Link>
          )}
        </div>
      </div>
      {replay?.feedback}
    </article>
  );
}

export function SessionHistory({
  runs,
  hasSessions,
  scenarios,
  viewerId,
}: ScenarioHistory & { viewerId: string }) {
  const { actionFor } = usePlaylistReplay(viewerId);
  const eligible = latestEligibleRuns(runs);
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
        const playlists = eligible.filter(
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
                  <RunCard
                    key={run.id}
                    run={run}
                    replay={
                      run.status === "completed" &&
                      run.target.kind === "playlist"
                        ? actionFor(run.target.playlistId, run.id)
                        : undefined
                    }
                  />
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
