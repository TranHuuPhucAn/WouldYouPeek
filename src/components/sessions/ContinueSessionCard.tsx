import Link from "next/link";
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
  const librarySection = variant === "library";
  const home = variant === "home";
  const Title = librarySection ? "h3" : "h2";
  return (
    <section
      className={home ? styles.card : "surface-card continue-session"}
      aria-label={librarySection ? "Continue Your Sessions" : "Saved session"}
    >
      <div>
        {librarySection ? (
          <h2>Continue Your Sessions</h2>
        ) : (
          <span className="eyebrow">Continue your session</span>
        )}
        <Title>{session.title}</Title>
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
        Resume session{" "}
        {home ? (
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24">
            <path
              d="M4 12h16m-7-7 7 7-7 7"
              stroke="currentColor"
              fill="none"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ) : (
          "→"
        )}
      </Link>
    </section>
  );
}
