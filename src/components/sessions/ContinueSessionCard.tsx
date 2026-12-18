import Link from "next/link";
import { LinkArrow } from "@/components/navigation/LinkArrow";
import type { SessionSummary } from "@/contracts/session";
import styles from "./continue.module.css";

export function ContinueSessionCard({
  session,
  variant = "playlists",
}: {
  session: SessionSummary;
  variant?: "home" | "library" | "playlists";
}) {
  if (session.status !== "in_progress") return null;
  const home = variant !== "playlists";
  return (
    <section
      className={home ? styles.card : "surface-card continue-session"}
      aria-label="Saved session"
    >
      <div>
        <span className="eyebrow">Continue your session</span>
        <h2>{session.title}</h2>
        {session.playlist && (
          <p className="quiet-note">
            Playlist by {session.playlist.credit.displayName}
          </p>
        )}
        <p>
          {session.answeredCount} of {session.totalCount} decisions saved.
        </p>
      </div>
      <Link
        href={`/play/${session.id}`}
        prefetch={home ? false : undefined}
        className={home ? styles.link : "button button-primary"}
      >
        Resume session {home ? <LinkArrow animated /> : "→"}
      </Link>
    </section>
  );
}
