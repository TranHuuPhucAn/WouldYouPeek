import { PreviewLink } from "@/components/library/PreviewLink";
import { useId } from "react";
import { ProgressBadge } from "./ProgressBadge";
import type { CardProgress } from "@/contracts/progress";
import Link from "next/link";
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
  const progressId = useId();
  const Heading = headingLevel === 3 ? "h3" : "h2";
  const href = `/library/playlists/${playlist.id}`;
  const count = `${playlist.itemCount} ${playlist.itemCount === 1 ? "decision" : "decisions"}`;
  const type =
    playlist.credit.kind === "editorial"
      ? "Curated playlist"
      : "Creator playlist";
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
    <article className={landscape.card}>
      <div className={landscape.metadata}>
        <span>{type}</span>
        <span>{count}</span>
      </div>
      <Heading className={landscape.title}>
        <PreviewLink
          aria-describedby={playlist.progress ? progressId : undefined}
          href={href}
        >
          {playlist.title}
        </PreviewLink>
      </Heading>
      {playlist.description && (
        <p className={landscape.description}>{playlist.description}</p>
      )}
      <ProgressBadge id={progressId} progress={playlist.progress} />
      <PlaylistPlayers players={playlist.players} prefetch={prefetch} />
      <div className={landscape.footer}>
        <span>By {playlist.credit.displayName}</span>
        <PreviewLink href={href}>Open playlist →</PreviewLink>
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
          <Link
            href={`/library/players/${player.id}?view=playlists`}
            prefetch={prefetch}
          >
            {player.displayName}
          </Link>
        </li>
      ))}
      {remaining > 0 && <li>+{remaining} more</li>}
    </ul>
  );
}
