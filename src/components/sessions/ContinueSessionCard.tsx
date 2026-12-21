import Link from "next/link";
import { LinkArrow } from "@/components/navigation/LinkArrow";
import type { SessionSummary } from "@/contracts/session";
import styles from "./continue.module.css";

export function ContinueSessionCard({ session }: { session: SessionSummary }) {
  if (session.status !== "in_progress") return null;
  return (
    <section className={styles.card} aria-label="Saved session">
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
        prefetch={false}
        className={styles.link}
      >
        Resume session <LinkArrow animated />
      </Link>
    </section>
  );
}
