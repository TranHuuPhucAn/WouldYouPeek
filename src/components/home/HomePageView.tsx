import Image from "next/image";
import Link from "next/link";
import type { AccountUser } from "@/contracts/auth";
import type {
  HomePageData,
  HomeResume as HomeResumeState,
} from "@/contracts/home";
import { ContinueSessionCard } from "@/components/sessions/ContinueSessionCard";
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
        <div>
          <p className={styles.kicker}>
            VALORANT / THE DECISION BEFORE THE PLAY
          </p>
          <h1>
            Your film room<span className={styles.accent}>.</span>
          </h1>
          <p className={styles.introDescription}>
            Study a real moment. Make your call. Compare.
          </p>
        </div>
        <Link href="/library" prefetch={false} className={styles.browseLink}>
          Browse Library <span aria-hidden="true">↗</span>
        </Link>
      </header>
      {data.recommendTutorial && <HomeTutorial />}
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

function HomeTutorial() {
  return (
    <section className={styles.hero} aria-labelledby="home-tutorial-heading">
      <div className={styles.heroCopy}>
        <p className={styles.kicker}>
          <span className={styles.coralLine} aria-hidden="true" /> TUTORIAL
        </p>
        <h2 id="home-tutorial-heading">Learn how to make your first call.</h2>
        <p>
          Follow one Scenario from the player’s point of view, through the
          decision, to the debrief.
        </p>
      </div>
      <figure className={styles.tutorialCard}>
        <div className={styles.tutorialFrame}>
          <Image
            src="/tutorial/decision.png"
            width={1280}
            height={900}
            sizes="(max-width: 760px) 100vw, 55vw"
            alt="TenZ on Bind. You are finishing your reload while your team takes A. What do you do next?"
          />
        </div>
        <figcaption className={styles.tutorialFooter}>
          <span>TenZ · Clove · Bind</span>
          <Link
            href="/tutorial"
            prefetch={false}
            className="button button-primary"
          >
            Take the Tutorial <span aria-hidden="true">→</span>
          </Link>
        </figcaption>
      </figure>
    </section>
  );
}

function HomeResume({ resume }: { resume: HomeResumeState }) {
  if (resume.status === "guest" || resume.status === "unverified") return null;
  if (resume.status === "unavailable") {
    return (
      <section className={styles.notice} aria-labelledby="home-resume-error">
        <h2 id="home-resume-error">Your saved session couldn’t load.</h2>
        <p>You can try again or check your session history.</p>
        <div className={styles.noticeActions}>
          <a href="/" className={styles.textLink}>
            Retry saved session →
          </a>
          <Link href="/history" prefetch={false} className={styles.textLink}>
            View History →
          </Link>
        </div>
      </section>
    );
  }
  if (!resume.data) return null;
  return (
    <div className={styles.resume}>
      <ContinueSessionCard session={resume.data} prefetch={false} />
    </div>
  );
}
