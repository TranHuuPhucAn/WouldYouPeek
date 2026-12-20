"use client";
import { usePlaylistReplay } from "@/components/library/usePlaylistReplay";
import {
  PlaylistPlayers,
  type PlaylistReplayAction,
} from "@/components/library/PlaylistCard";
import Link from "next/link";
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { LinkArrow } from "@/components/navigation/LinkArrow";
import { CollectionRow } from "@/components/library/CollectionRow";
import browse from "@/components/library/LibraryView.module.css";

import type {
  HistoryRun,
  HistoryScenario,
  ScenarioHistory,
} from "@/contracts/history";
import { savedScenarioHref } from "@/lib/saved-scenario-href";
import { useScenarioReplay } from "@/hooks/use-scenario-replay";
import { PortraitScenarioDetails } from "@/components/library/ScenarioCard";
import { analysisCredit } from "@/lib/analysis-credit";
import portrait from "@/components/library/PortraitScenarioCard.module.css";
import landscape from "@/components/library/LandscapePlaylistCard.module.css";
import styles from "./SessionHistory.module.css";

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
  const { replay, pending, error, dialog } = useScenarioReplay(
    viewerId,
    item.scenarioId,
    item.title,
    item.active ?? undefined,
  );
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
            href={savedScenarioHref(item)}
            replay={
              item.completed && item.replayAvailable
                ? { onReplay: () => void replay(), pending }
                : undefined
            }
          />
        </div>
        {pending && <p role="status">Opening Setup…</p>}
        {error && <p role="alert">{error}</p>}
        {dialog}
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

type Collection = "Scenario" | "Playlist" | "Demo";

function HistoryRow({
  label,
  count,
  children,
  expanded,
  onExpand,
}: {
  label: Collection;
  count: number;
  children: ReactNode;
  expanded: Collection | null;
  onExpand: (value: Collection | null) => void;
}) {
  const action = useRef<HTMLButtonElement>(null);
  const left = useRef(0);
  const top = useRef<number | null>(null);
  const open = expanded === label;
  useLayoutEffect(() => {
    if (top.current === null) return;
    action.current?.focus({ preventScroll: true });
    const destination = open ? 0 : top.current;
    if (window.scrollY !== destination)
      window.scrollTo({ top: destination, behavior: "instant" });
    if (open)
      action.current?.scrollIntoView?.({
        block: "nearest",
        behavior: "instant",
      });
    if (!open) top.current = null;
  }, [open]);

  if (!count) return null;
  const name = label === "Demo" ? "Demo run" : label.toLowerCase();
  const summary = `${count} ${name}${count === 1 ? "" : "s"}`;
  const title = label === "Demo" ? "Demo runs" : label + "s";
  if (open)
    return (
      <section aria-label={title} className={browse.results}>
        <div>
          <button
            type="button"
            className="secondary-action"
            ref={action}
            onClick={() => onExpand(null)}
          >
            ← Back to History
          </button>
        </div>
        <div className={styles.gridTitle}>
          <h2>{title}</h2>
          <span>{summary}</span>
        </div>
        <div
          className={
            label === "Scenario" ? browse.scenarioGrid : browse.playlistGrid
          }
        >
          {children}
        </div>
      </section>
    );
  return (
    <div hidden={expanded !== null}>
      <CollectionRow
        title={title}
        scrollPosition={left}
        action={
          count > 1 && (
            <button
              type="button"
              aria-label={`View all ${name}s`}
              ref={action}
              onClick={() => {
                top.current = window.scrollY;
                onExpand(label);
              }}
            >
              View all <LinkArrow diagonal />
            </button>
          )
        }
        count={summary}
        kind={label === "Scenario" ? "scenario" : "playlist"}
        itemName={name}
        status=""
        error={false}
        pending={false}
      >
        {children}
      </CollectionRow>
    </div>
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
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<Collection | null>(null);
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
  const term = query.trim().toLowerCase();
  const matches = (value: string) => value.toLowerCase().includes(term);
  const items = scenarios.filter(
    (item) =>
      item.completed === completed &&
      (matches(item.title) || matches(item.players)),
  );
  const selectedRuns = runs.filter(
    (run) =>
      (run.status === "completed") === completed &&
      (matches(run.title) ||
        run.playlist?.players.some((player) => matches(player.displayName)) ||
        run.mapsAndAgents?.some(matches)),
  );
  const playlists = selectedRuns.filter(
    (run) => run.target.kind === "playlist",
  );
  const demos = selectedRuns.filter((run) => run.target.kind === "demo");
  const count = items.length + selectedRuns.length;
  const row = { expanded, onExpand: setExpanded };
  function selectStatus(next: number) {
    setExpanded(null);
    setTab(next);
  }
  function filter(value: string) {
    setExpanded(null);
    setQuery(value);
  }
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
              onClick={() => selectStatus(index)}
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
                selectStatus(next);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className={browse.search} role="search">
          <input
            ref={search}
            type="search"
            aria-label="Search History"
            placeholder="Title, player, map or agent"
            value={query}
            onChange={(event) => filter(event.target.value)}
          />
          {query && (
            <button
              type="button"
              className="secondary-action"
              onClick={() => {
                filter("");
                search.current?.focus();
              }}
            >
              Clear search
            </button>
          )}
        </div>
      </div>
      <div
        className={browse.groups}
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={`${id}-tab-${tab}`}
        tabIndex={0}
      >
        <p role="status" className={count ? "sr-only" : undefined}>
          {count
            ? `${tabs[tab]} · ${count} ${count === 1 ? "result" : "results"}`
            : term
              ? `No matches in ${tabs[tab]}.`
              : completed
                ? "No completed practice yet."
                : "You’re all caught up."}
        </p>
        <HistoryRow
          {...row}
          key={`scenario-${tab}-${term}`}
          label="Scenario"
          count={items.length}
        >
          {items.map((item) => (
            <HistoryCard
              key={JSON.stringify([
                viewerId,
                item.scenarioId,
                item.sessionId,
                item.active?.id,
                item.active?.revision,
                item.replayAvailable,
              ])}
              item={item}
              viewerId={viewerId}
            />
          ))}
        </HistoryRow>
        <HistoryRow
          {...row}
          key={`playlist-${tab}-${term}`}
          label="Playlist"
          count={playlists.length}
        >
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
        <HistoryRow
          {...row}
          key={`demo-${tab}-${term}`}
          label="Demo"
          count={demos.length}
        >
          {demos.map((run) => (
            <RunCard key={run.id} run={run} />
          ))}
        </HistoryRow>
      </div>
    </>
  );
}
