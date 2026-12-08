import Link from "next/link";
import type { SessionSummary } from "@/contracts/session";

export function ContinueSessionCard({
  session,
  prefetch,
  librarySection = false,
}: {
  session: SessionSummary;
  prefetch?: boolean;
  librarySection?: boolean;
}) {
  if (session.status !== "in_progress") return null;
  const Title = librarySection ? "h3" : "h2";
  return (
    <section
      className="surface-card continue-session"
      aria-label={librarySection ? "Continue Your Sessions" : "Saved session"}
    >
      <div>
        {librarySection ? (
          <h2>Continue Your Sessions</h2>
        ) : (
          <span className="eyebrow">CONTINUE YOUR SESSION</span>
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
        prefetch={prefetch}
        className="button button-primary"
      >
        Resume session →
      </Link>
    </section>
  );
}
