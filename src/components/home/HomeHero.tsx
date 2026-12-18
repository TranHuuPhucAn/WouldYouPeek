import Link from "next/link";
import type { HomeScenarioCard, HomeSection } from "@/contracts/home";
import feature from "./featured.module.css";
import styles from "./home.module.css";

export function HomeHero({
  featured,
}: {
  featured: HomeSection<HomeScenarioCard | null>;
}) {
  const failed = featured.status === "unavailable";
  const moment = failed ? null : featured.data;
  if (!moment) {
    return (
      <section aria-labelledby="home-feature-label">
        <p className={feature.label} id="home-feature-label">
          Featured Moment
        </p>
        <h2 className={feature.title}>
          {failed
            ? "The featured moment couldn’t load."
            : "Published moments will appear here."}
        </h2>
        {failed ? (
          <>
            <p className={feature.metadata}>
              The Library and other collections are still worth exploring.
            </p>
            <a className={feature.link} href="/">
              Retry featured moment →
            </a>
          </>
        ) : (
          <>
            <p className={feature.metadata}>
              Visit the Library or bring a moment of your own to study.
            </p>
            <Link href="/library" prefetch={false} className={feature.link}>
              Explore the Library →
            </Link>
          </>
        )}
      </section>
    );
  }

  const href = `/library/${moment.id}`;
  return (
    <section className={feature.layout} aria-labelledby="home-feature-label">
      <div>
        <p className={feature.label} id="home-feature-label">
          Featured Moment
        </p>
        <h2 className={feature.title}>{moment.title}</h2>
        <p className={feature.metadata}>{momentMetadata(moment)}</p>
        <Link
          href={href}
          prefetch={false}
          className={feature.link}
          aria-label={`Explore moment: ${moment.title}`}
        >
          Explore moment
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <path d="M4 12h16m-7-7 7 7-7 7" />
          </svg>
        </Link>
      </div>
      <Link className={feature.card} href={href} prefetch={false}>
        <span className={feature.row}>
          <span className={feature.label}>{moment.topic}</span>
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <path d="M5 19 19 5M6 5h13v13" />
          </svg>
        </span>
        <strong>{moment.editorialPrompt ?? moment.title}</strong>
        <small>{homeAnalysisLabel(moment)}</small>
      </Link>
    </section>
  );
}

export function HomeMomentCard({ moment }: { moment: HomeScenarioCard }) {
  return (
    <article className={styles.momentCard}>
      <div className={styles.momentBody}>
        <p className={styles.topic}>{moment.topic}</p>
        <h3>
          <Link href={`/library/${moment.id}`} prefetch={false}>
            {moment.title}
          </Link>
        </h3>
        <p className={styles.metadata}>{momentMetadata(moment)}</p>
      </div>
      <div className={styles.momentFooter}>
        <p className={styles.attribution}>{homeAnalysisLabel(moment)}</p>
        <Link
          href={`/library/${moment.id}`}
          prefetch={false}
          className={styles.textLink}
          aria-label={`Explore moment: ${moment.title}`}
        >
          Explore moment <span aria-hidden="true">↗</span>
        </Link>
      </div>
    </article>
  );
}

function momentMetadata(moment: HomeScenarioCard) {
  return [moment.player.displayName, moment.map, moment.agent]
    .filter(Boolean)
    .join(" · ");
}

function homeAnalysisLabel(moment: HomeScenarioCard) {
  const origin = moment.editorialOrigin === "curated" ? "Curated · " : "";
  const analysis =
    moment.provenance === "ai"
      ? "AI-authored analysis"
      : moment.provenance === "ai-assisted"
        ? "Creator-reviewed · AI-assisted analysis"
        : "Creator-authored analysis";
  return `${origin}${analysis}`;
}
