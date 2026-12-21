"use client";
import { PreviewPlayerLink } from "./PlayerNavigation";
import { useState } from "react";
import type { SessionSnapshot } from "@/contracts/session";
import { PreviewPlayback } from "./PreviewPlayback";
import Link from "next/link";
import type { AccountUser } from "@/contracts/auth";
import type { HistoryRun } from "@/contracts/history";
import type { PlaylistDetail } from "@/contracts/playlist";
import { analysisCredit } from "@/lib/analysis-credit";
import { SessionStart } from "@/components/sessions/SessionStart";
import { PreviewPanel } from "./PreviewPanel";
import styles from "./PreviewPanel.module.css";

const browse = "/library/playlists";

export function LibraryPlaylistDetail({
  playlist,
  viewer,
  saved,
}: {
  playlist: PlaylistDetail | null;
  viewer: AccountUser | null;
  saved?: HistoryRun;
}) {
  const [start, setStart] = useState<SessionSnapshot>();
  if (start && viewer?.emailVerified)
    return <PreviewPlayback session={start} viewer={viewer} />;
  if (!playlist)
    return (
      <PreviewPanel label="Playlist preview" fallback={browse}>
        <h1>This playlist is unavailable.</h1>
        <Link href={browse} className="primary-action">
          Browse playlists
        </Link>
        {viewer?.emailVerified && (
          <p>
            <Link href="/history" className={styles.link}>
              View saved sessions
            </Link>
          </p>
        )}
      </PreviewPanel>
    );
  const curated = playlist.credit.kind === "editorial";
  return (
    <PreviewPanel
      label="Playlist preview"
      fallback={browse}
      actions={
        saved?.status === "in_progress" ? (
          <div className="scenario-start">
            <Link className="primary-action" href={`/play/${saved.id}`}>
              Resume playlist
            </Link>
            <p className={styles.progress}>
              {saved.answeredCount} of {saved.totalCount}{" "}
              {saved.totalCount === 1 ? "scenario" : "scenarios"} completed
            </p>
          </div>
        ) : (
          <SessionStart
            target={{ kind: "playlist", playlistId: playlist.id }}
            expectedPublicationVersion={playlist.publicationVersion}
            viewer={viewer}
            replayPlaylist={saved?.status === "completed"}
            onFreshStart={setStart}
            returnTo={`${browse}/${playlist.id}`}
          />
        )
      }
      details={
        <>
          <h2>Play order</h2>
          <ol aria-label="Play order" className={styles.sequence}>
            {playlist.items.map((item, index) => (
              <li key={item.scenarioId}>
                <span aria-hidden="true">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <div>
                  <h3>{item.title}</h3>
                  <p>
                    {item.player.displayName} · {item.map} · {item.agent}
                  </p>
                  <p className={styles.muted}>
                    {item.topic} ·{" "}
                    {item.sourceKind === "youtube"
                      ? "YouTube"
                      : "Uploaded recording"}{" "}
                    ·{" "}
                    {analysisCredit({
                      provenance: item.provenance,
                      editorialOrigin: curated ? "curated" : "creator",
                    })}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </>
      }
    >
      <span className={styles.topic}>
        {curated ? "Curated playlist" : "Creator playlist"}
      </span>
      <h1>{playlist.title}</h1>
      <p className={styles.metadata}>
        {playlist.itemCount}{" "}
        {playlist.itemCount === 1 ? "scenario" : "scenarios"} · By{" "}
        {playlist.credit.displayName}
      </p>
      {playlist.description && (
        <p className={styles.description}>{playlist.description}</p>
      )}
      <ul aria-label="Included players" className={styles.players}>
        {playlist.players.map((player) => (
          <li key={player.id}>
            <PreviewPlayerLink
              className={styles.link}
              view="playlists"
              id={player.id}
            >
              {player.displayName}
            </PreviewPlayerLink>
          </li>
        ))}
      </ul>
    </PreviewPanel>
  );
}
