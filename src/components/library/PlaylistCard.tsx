import Link from "next/link";
import type { ReactNode } from "react";
import type { PlaylistPreview } from "@/contracts/playlist";
import { LibraryCardCrosshair } from "./LibraryCardCrosshair";
import styles from "./LibraryCard.module.css";

export type PlaylistReplayAction = {
  kind: "replay";
  onReplay: () => void;
  pending: boolean;
  feedback?: ReactNode;
};

type LibraryAction = { kind: "open" } | PlaylistReplayAction;

export function PlaylistCard({
  playlist,
  headingLevel = 2,
  prefetch,
  libraryAction,
}: {
  playlist: PlaylistPreview;
  headingLevel?: 2 | 3;
  prefetch?: boolean;
  libraryAction?: LibraryAction;
}) {
  const Heading = headingLevel === 3 ? "h3" : "h2";
  const href = `/library/playlists/${playlist.id}`;
  const titleLink = (
    <Link href={href} prefetch={prefetch}>
      {playlist.title}
    </Link>
  );
  const replay = libraryAction?.kind === "replay" ? libraryAction : undefined;
  const count = `${playlist.itemCount} ${playlist.itemCount === 1 ? "decision" : "decisions"}`;
  const type =
    playlist.credit.kind === "editorial"
      ? "Curated playlist"
      : "Creator playlist";
  const players = (
    <ul
      className={
        libraryAction
          ? `playlist-players ${styles.players}`
          : "playlist-players"
      }
      aria-label="Included players"
    >
      {playlist.players.map((player) => (
        <li key={player.id}>
          {replay ? (
            <span>{player.displayName}</span>
          ) : (
            <Link
              href={`/library/players/${player.id}?view=playlists`}
              prefetch={prefetch}
            >
              {player.displayName}
            </Link>
          )}
        </li>
      ))}
    </ul>
  );
  if (libraryAction) {
    return (
      <article className={styles.container}>
        <div className={styles.card}>
          <LibraryCardCrosshair />
          <p className={styles.kicker}>
            <span>{type}</span> · <span>{count}</span>
          </p>
          <Heading className={replay ? undefined : styles.openTitle}>
            {replay ? playlist.title : titleLink}
          </Heading>
          <p className={styles.description}>{playlist.description}</p>
          {players}
          <div className={styles.footer}>
            <span className={styles.credit}>
              By {playlist.credit.displayName}
            </span>
            {replay ? (
              <button
                className={styles.action}
                type="button"
                aria-label={`Replay playlist → ${playlist.title}`}
                disabled={replay.pending}
                onClick={replay.onReplay}
              >
                Replay playlist →
              </button>
            ) : (
              <Link className={styles.action} href={href} prefetch={prefetch}>
                Explore playlist →
              </Link>
            )}
          </div>
          {replay?.feedback && (
            <div className={styles.replayFeedback}>{replay.feedback}</div>
          )}
        </div>
      </article>
    );
  }
  return (
    <article className="surface-card playlist-card">
      <span className="eyebrow">
        {count.toUpperCase()} · {type.toUpperCase()}
      </span>
      <Heading>{titleLink}</Heading>
      <p className="playlist-description">{playlist.description}</p>
      <p className="quiet-note">By {playlist.credit.displayName}</p>
      {players}
      <Link className="text-button" href={href} prefetch={prefetch}>
        Explore playlist →
      </Link>
    </article>
  );
}
