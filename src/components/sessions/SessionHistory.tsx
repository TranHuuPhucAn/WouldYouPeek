"use client";
import { usePlaylistReplay } from "@/components/library/usePlaylistReplay";
import {
  PlaylistPlayers,
  type PlaylistReplayAction,
} from "@/components/library/PlaylistCard";
import Link from "next/link";
import { useId, useState, useSyncExternalStore, type ReactNode } from "react";
import { CollectionRow } from "@/components/library/CollectionRow";
import browse from "@/components/library/LibraryView.module.css";

import type {
  HistoryRun,
  HistoryScenario,
  ScenarioHistory,
} from "@/contracts/history";
import { useScenarioReplay } from "@/hooks/use-scenario-replay";
import { PortraitScenarioDetails } from "@/components/library/ScenarioCard";
import { analysisCredit } from "@/lib/analysis-credit";
import portrait from "@/components/library/PortraitScenarioCard.module.css";
import landscape from "@/components/library/LandscapePlaylistCard.module.css";
import styles from "./SessionHistory.module.css";
import { ReplacementDialog } from "./ReplacementDialog";

const clock = new Intl.DateTimeFormat("en-GB", { timeStyle: "short" });
const dayMonth = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
});
const subscribe = () => () => {};

function localAccessTime(at: Date) {
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const day = at.toDateString();
  const label =
    day === today.toDateString()
      ? "Today"
      : day === yesterday.toDateString()
        ? "Yesterday"
        : dayMonth.format(at) +
          (at.getFullYear() === today.getFullYear()
            ? ""
            : " " + at.getFullYear());
  return `${label} · ${clock.format(at)}`;
}

function AccessTime({ value }: { value: string }) {
  // The server doesn't know the reader's time zone. Hydrate with UTC first.
  const local = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const at = new Date(value);
  return (
    <time dateTime={value} title={value} aria-label={value}>
      {local ? localAccessTime(at) : at.toUTCString()}
    </time>
  );
}

function HistoryActions({
  title,
  kind,
  href,
  accessedAt,
  completed,
  replay,
}: {
  title: string;
  kind: "scenario" | "playlist" | "session";
  href: string;
  accessedAt: string;
  completed: boolean;
  replay?: Pick<PlaylistReplayAction, "onReplay" | "pending">;
}) {
  const action = completed ? "Review" : "Resume";
  const label =
    completed && kind === "scenario"
      ? "Review saved decision"
      : `${action} ${kind}`;
  return (
    <>
      <div className={styles.actions} data-completed={completed}>
        <AccessTime value={accessedAt} />
        <Link href={href} aria-label={`${label} · ${title}`} prefetch={false}>
          {completed ? action : label} →
        </Link>
        {replay && (
          <button
            type="button"
            aria-label={`Replay ${kind} · ${title}`}
            onClick={replay.onReplay}
            disabled={replay.pending}
          >
            Replay
          </button>
        )}
      </div>
      {completed && kind !== "session" && !replay && (
        <p className={styles.unavailable}>
          Replay unavailable. This {kind} is no longer available for new
          attempts.
        </p>
      )}
    </>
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
  const sessionPath = `/play/${item.sessionId}`;
  const query = new URLSearchParams({ review: item.scenarioId });
  if (item.reviewRevision !== undefined)
    query.set("reviewRevision", String(item.reviewRevision));
  return (
    <article className={portrait.card}>
      <div className={portrait.content}>
        <PortraitScenarioDetails item={item} players={item.players} />
        <div className={portrait.footer}>
          <span>{analysisCredit(item)}</span>
          <HistoryActions
            kind="scenario"
            title={item.title}
            completed={item.completed}
            accessedAt={item.accessedAt}
            href={item.completed ? `${sessionPath}?${query}` : sessionPath}
            replay={
              item.completed && item.replayAvailable
                ? { onReplay: () => void replay(), pending }
                : undefined
            }
          />
        </div>
        {pending && <p role="status">Opening Setup…</p>}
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
      </div>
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
  const playlist = run.target.kind === "playlist";
  const completed = run.status === "completed";
  return (
    <article className={landscape.card}>
      <div className={landscape.metadata}>
        <span>{playlist ? "Playlist" : "Demo"}</span>
        <span>
          {run.answeredCount} of {run.totalCount} decisions saved
        </span>
      </div>
      <h3 className={landscape.title}>{run.title}</h3>
      {run.description && (
        <p className={landscape.description}>{run.description}</p>
      )}
      {run.playlist && (
        <>
          <PlaylistPlayers players={run.playlist.players} prefetch={false} />
          <p className={styles.credit}>
            Playlist by {run.playlist.credit.displayName}
          </p>
        </>
      )}
      <HistoryActions
        kind={playlist ? "playlist" : "session"}
        title={run.title}
        completed={completed}
        accessedAt={run.accessedAt}
        href={`/play/${run.id}`}
        replay={replay}
      />
      {replay?.feedback && (
        <div className={styles.feedback}>{replay.feedback}</div>
      )}
    </article>
  );
}

function HistoryRow({
  label,
  count,
  children,
}: {
  label: "Scenario" | "Playlist" | "Demo";
  count: number;
  children: ReactNode;
}) {
  if (!count) return null;
  const name = label === "Demo" ? "Demo run" : label.toLowerCase();
  const summary = `${count} ${name}${count === 1 ? "" : "s"}`;
  return (
    <CollectionRow
      title={label === "Demo" ? "Demo runs" : label + "s"}
      count={summary}
      kind={label === "Scenario" ? "scenario" : "playlist"}
      itemName={name}
      status=""
      error={false}
      pending={false}
    >
      {children}
    </CollectionRow>
  );
}

const tabs = ["In progress", "Completed"] as const;
export function SessionHistory({
  runs,
  scenarios,
  viewerId,
}: ScenarioHistory & { viewerId: string }) {
  const { actionFor } = usePlaylistReplay(viewerId);
  const id = useId();
  const [tab, setTab] = useState(() =>
    runs.some((run) => run.status === "in_progress") ||
    scenarios.some((item) => !item.completed)
      ? 0
      : 1,
  );
  if (!runs.length && !scenarios.length)
    return (
      <section className={styles.empty}>
        <h2>Your first session starts here.</h2>
        <p>Saved decisions and completed debriefs will appear here.</p>
        <Link href="/library" className="primary-action">
          Browse scenarios →
        </Link>
      </section>
    );
  const completed = tab === 1;
  const items = scenarios.filter((item) => item.completed === completed);
  const selectedRuns = runs.filter(
    (run) => (run.status === "completed") === completed,
  );
  const playlists = selectedRuns.filter(
    (run) => run.target.kind === "playlist",
  );
  const demos = selectedRuns.filter((run) => run.target.kind === "demo");
  return (
    <>
      <div className={browse.toolbar}>
        <div
          className={browse.tabs}
          role="tablist"
          aria-label="Practice status"
        >
          {tabs.map((label, index) => (
            <button
              key={label}
              type="button"
              role="tab"
              id={`${id}-tab-${index}`}
              aria-selected={tab === index}
              aria-controls={`${id}-panel`}
              tabIndex={tab === index ? 0 : -1}
              onClick={() => setTab(index)}
              onKeyDown={(event) => {
                if (
                  !["ArrowLeft", "ArrowRight", "Home", "End"].includes(
                    event.key,
                  )
                )
                  return;
                event.preventDefault();
                const next =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? 1
                      : 1 - index;
                document.getElementById(`${id}-tab-${next}`)?.focus();
                setTab(next);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div
        key={tab}
        className={browse.groups}
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={`${id}-tab-${tab}`}
        tabIndex={0}
      >
        {!items.length && !selectedRuns.length && (
          <p role="status">
            {completed ? "No completed practice yet." : "You’re all caught up."}
          </p>
        )}
        <HistoryRow label="Scenario" count={items.length}>
          {items.map((item) => (
            <HistoryCard
              key={item.scenarioId}
              item={item}
              viewerId={viewerId}
            />
          ))}
        </HistoryRow>
        <HistoryRow label="Playlist" count={playlists.length}>
          {playlists.map((run) => (
            <RunCard
              key={run.id}
              run={run}
              replay={
                completed &&
                run.replayAvailable &&
                run.target.kind === "playlist"
                  ? actionFor(run.target.playlistId)
                  : undefined
              }
            />
          ))}
        </HistoryRow>
        <HistoryRow label="Demo" count={demos.length}>
          {demos.map((run) => (
            <RunCard key={run.id} run={run} />
          ))}
        </HistoryRow>
      </div>
    </>
  );
}
