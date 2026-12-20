import { PreviewLink } from "./PreviewLink";
import { PlaylistPlayerLink } from "./PlayerNavigation";
import { useId } from "react";
import { ProgressBadge } from "./ProgressBadge";
import type { CardProgress } from "@/contracts/progress";
import type { ReactNode } from "react";
import type { PlaylistPreview } from "@/contracts/playlist";
import { LibraryCardCrosshair } from "./LibraryCardCrosshair";
import landscape from "./LandscapePlaylistCard.module.css";
import styles from "./LibraryCard.module.css";

export type PlaylistReplayAction = {
  kind: "replay";
  onReplay: () => void;
  pending: boolean;
  feedback?: ReactNode;
};

export function PlaylistCard({
  playlist,
  headingLevel = 2,
  prefetch,
  libraryAction: replay,
}: {
  playlist: PlaylistPreview & CardProgress;
  headingLevel?: 2 | 3;
  prefetch?: boolean;
  libraryAction?: PlaylistReplayAction;
}) {
  const Heading = headingLevel === 3 ? "h3" : "h2";

  const { count, type } = cardLabels(playlist);
  if (replay) {
    return (
      <article className={styles.container}>
        <div className={styles.card}>
          <LibraryCardCrosshair />
          <p className={styles.kicker}>
            <span>{type}</span> · <span>{count}</span>
          </p>
          <Heading>{playlist.title}</Heading>
          <p className={styles.description}>{playlist.description}</p>
          <ul
            className={`playlist-players ${styles.players}`}
            aria-label="Included players"
          >
            {playlist.players.map((player) => (
              <li key={player.id}>
                <span>{player.displayName}</span>
              </li>
            ))}
          </ul>
          <div className={styles.footer}>
            <span className={styles.credit}>
              By {playlist.credit.displayName}
            </span>
            <button
              className={styles.action}
              type="button"
              aria-label={`Replay playlist → ${playlist.title}`}
              disabled={replay.pending}
              onClick={replay.onReplay}
            >
              Replay playlist →
            </button>
          </div>
          {replay.feedback && (
            <div className={styles.replayFeedback}>{replay.feedback}</div>
          )}
        </div>
      </article>
    );
  }
  return (
    <LandscapePlaylistCard
      playlist={playlist}
      headingLevel={headingLevel}
      prefetch={prefetch}
    />
  );
}

type CardDetails = Pick<
  PlaylistPreview,
  "title" | "description" | "itemCount" | "credit" | "players"
>;
function cardLabels(playlist: CardDetails) {
  const count = `${playlist.itemCount} ${playlist.itemCount === 1 ? "decision" : "decisions"}`;
  const type =
    playlist.credit.kind === "editorial"
      ? "Curated playlist"
      : "Creator playlist";
  return { count, type };
}

export function LandscapePlaylistCard({
  playlist,
  headingLevel = 2,
  prefetch,
  sequenceHref,
}: {
  headingLevel?: 2 | 3;
  prefetch?: boolean;
} & (
  | { playlist: CardDetails; sequenceHref: string }
  | { playlist: PlaylistPreview & CardProgress; sequenceHref?: never }
)) {
  const progressId = useId();
  const Heading = headingLevel === 3 ? "h3" : "h2";
  const { count, type } = cardLabels(playlist);
  const progress = sequenceHref !== undefined ? undefined : playlist.progress;
  // Opening a draft card should show this review's sequence, even if an older version is public.
  const open = (label: string) =>
    sequenceHref !== undefined ? (
      <a href={sequenceHref}>{label}</a>
    ) : (
      <PreviewLink
        aria-describedby={progress ? progressId : undefined}
        href={`/library/playlists/${playlist.id}`}
      >
        {label}
      </PreviewLink>
    );
  return (
    <article className={landscape.card}>
      <div className={landscape.metadata}>
        <span>{type}</span>
        <span>{count}</span>
      </div>
      <Heading className={landscape.title}>{open(playlist.title)}</Heading>
      {playlist.description && (
        <p className={landscape.description}>{playlist.description}</p>
      )}
      <ProgressBadge id={progressId} progress={progress} />
      <PlaylistPlayers players={playlist.players} prefetch={prefetch} />
      <div className={landscape.footer}>
        <span>By {playlist.credit.displayName}</span>
        {open("Open playlist →")}
      </div>
    </article>
  );
}

export function PlaylistPlayers({
  players,
  prefetch,
}: {
  players: PlaylistPreview["players"];
  prefetch?: boolean;
}) {
  const remaining = players.length - 3;
  return (
    <ul className={landscape.players} aria-label="Included players">
      {players.slice(0, 3).map((player) => (
        <li key={player.id}>
          <PlaylistPlayerLink id={player.id}>
            {player.displayName}
          </PlaylistPlayerLink>
        </li>
      ))}
      {remaining > 0 && <li>+{remaining} more</li>}
    </ul>
  );
}
