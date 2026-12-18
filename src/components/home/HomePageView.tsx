import Link from "next/link";
import type { AccountUser } from "@/contracts/auth";
import type {
  HomePageData,
  HomeResume as HomeResumeState,
} from "@/contracts/home";
import { ContinueSessionCard } from "@/components/sessions/ContinueSessionCard";
import { TutorialShowcase } from "./TutorialShowcase";
import { HomeHero } from "./HomeHero";
import {
  HomePlayerSection,
  HomePlaylistSection,
  HomeMomentSection,
} from "./HomeCollections";
import { HomeCreatorInvitation } from "./HomeCreatorInvitation";
import styles from "./home.module.css";

export type HomeViewer = Pick<AccountUser, "role" | "emailVerified"> | null;

export function HomePageView({
  data,
  viewer,
}: {
  data: HomePageData;
  viewer: HomeViewer;
}) {
  return (
    <main className={styles.home}>
      <header className={styles.intro}>
        <h1>
          Pro level situation. <br />
          Make your decision<span className={styles.accent}>.</span>
        </h1>
        <p>
          Step into a pro Valorant player’s POV. Make your call before the
          action unfolds, then see what they did and understand the reasoning
          behind each choice.
        </p>
        <div className={styles.actions}>
          <Link href="/tutorial" prefetch={false} className={styles.start}>
            <svg width="16" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M6 4 20 12 6 20z"
                fill="currentColor"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinejoin="round"
              />
            </svg>
            Start with the tutorial
          </Link>
          <Link href="/library" prefetch={false}>
            Visit the library
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M4 12h16m-7-7 7 7-7 7"
                stroke="currentColor"
                fill="none"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </Link>
        </div>
      </header>
      <TutorialShowcase />
      <HomeResume resume={data.resume} />
      <HomeHero featured={data.featured} />
      <HomePlayerSection section={data.players} />
      <HomePlaylistSection section={data.playlists} />
      <HomeMomentSection section={data.moments} />
      <HomeCreatorInvitation viewer={viewer} />
      <footer className={styles.footer}>
        <span>MAKE THE CALL. THEN LEARN WHY.</span>
        <span>Would You Peek?</span>
      </footer>
    </main>
  );
}

function HomeResume({ resume }: { resume: HomeResumeState }) {
  if (resume.status === "guest" || resume.status === "unverified") return null;
  if (resume.status === "unavailable") {
    return (
      <div className={styles.resume}>
        <section className={styles.notice} aria-labelledby="home-resume-error">
          <h2 id="home-resume-error">Your saved session couldn’t load.</h2>
          <p>You can try again or check your session history.</p>
          <div className={styles.noticeActions}>
            <a href="/" className={styles.textLink}>
              Retry saved session <span aria-hidden="true">→</span>
            </a>
            <Link href="/history" prefetch={false} className={styles.textLink}>
              View History <span aria-hidden="true">→</span>
            </Link>
          </div>
        </section>
      </div>
    );
  }
  if (resume.data?.status !== "in_progress") return null;
  return (
    <div className={styles.resume}>
      <ContinueSessionCard session={resume.data} variant="home" />
    </div>
  );
}
