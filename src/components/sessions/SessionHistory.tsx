"use client";
import { usePlaylistReplay } from "@/components/library/usePlaylistReplay";
import type { PlaylistReplayAction } from "@/components/library/PlaylistCard";
import Link from "next/link";

import type {
  HistoryRun,
  HistoryScenario,
  ScenarioHistory,
} from "@/contracts/history";
import { useScenarioReplay } from "@/hooks/use-scenario-replay";
import { LibraryCardCrosshair } from "@/components/library/LibraryCardCrosshair";
import styles from "@/components/library/LibraryCard.module.css";
import { ReplacementDialog } from "./ReplacementDialog";

const accessTime = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "medium",
  timeZone: "UTC",
});

function AccessTime({ value }: { value: string }) {
  return (
    <time className={styles.credit} dateTime={value}>
      {accessTime.format(new Date(value))} UTC
    </time>
  );
}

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
  const label = item.completed ? "Review saved decision" : "Resume scenario";
  const sessionPath = `/play/${item.sessionId}`;
  return (
    <article className={styles.container}>
      <div className={styles.card}>
        <LibraryCardCrosshair />
        <p className={styles.kicker}>Scenario · {item.topic}</p>
        <h3>{item.title}</h3>
        <p className={styles.meta}>{item.players}</p>
        <p className={styles.context}>{item.context}</p>
        <div className={styles.footer}>
          <AccessTime value={item.accessedAt} />
          <Link
            className={styles.historyAction}
            aria-label={`${label} · ${item.title}`}
            href={
              item.completed
                ? `${sessionPath}?review=${encodeURIComponent(item.scenarioId)}`
                : sessionPath
            }
          >
            {label} →
          </Link>
          {canReplay && (
            <button
              className={styles.replayAction}
              aria-label={`Replay scenario · ${item.title}`}
              disabled={pending}
              onClick={() => void replay()}
            >
              {pending ? "Opening Setup…" : "Replay scenario →"}
            </button>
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

function RunCard({
  run,
  replay,
}: {
  run: HistoryRun;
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
          <AccessTime value={run.accessedAt} />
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
              <div
                className="history-cards"
                role="region"
                aria-label={`${status} scenarios`}
                tabIndex={0}
              >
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
              <div
                className="history-cards"
                role="region"
                aria-label={`${status} playlists`}
                tabIndex={0}
              >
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
