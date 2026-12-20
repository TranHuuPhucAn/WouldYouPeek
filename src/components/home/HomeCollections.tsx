import { PreviewLink } from "@/components/library/PreviewLink";
import Link from "next/link";
import type {
  HomePlayerCard as HomePlayerGroup,
  HomeScenarioCard,
  HomeSection,
} from "@/contracts/home";
import type { PlaylistPreview } from "@/contracts/playlist";
import { HomeMomentCard } from "./HomeHero";
import { LinkArrow } from "@/components/navigation/LinkArrow";
import feature from "./featured.module.css";
import styles from "./collections.module.css";

function CollectionHeading({
  id,
  title,
  action,
  href,
}: {
  id: string;
  title: string;
  action: string;
  href: string;
}) {
  return (
    <div className={styles.heading}>
      <h2 id={id}>{title}</h2>
      <Link href={href} prefetch={false} className={styles.link}>
        {action} <LinkArrow animated />
      </Link>
    </div>
  );
}

export function HomePlayerSection({
  section,
}: {
  section: HomeSection<HomePlayerGroup[]>;
}) {
  return (
    <section aria-labelledby="home-players-heading">
      <CollectionHeading
        id="home-players-heading"
        title="Study a player"
        action="View all players"
        href="/library"
      />
      {section.status === "unavailable" ? (
        <HomeSectionUnavailable label="Player scenarios" />
      ) : section.data.length ? (
        <div className={styles.playerGrid}>
          {section.data.map((group) => (
            <HomePlayerCard key={group.player.id} group={group} />
          ))}
        </div>
      ) : (
        <p className={styles.notice}>No player scenarios are published yet.</p>
      )}
    </section>
  );
}

export function HomePlaylistSection({
  section,
}: {
  section: HomeSection<PlaylistPreview[]>;
}) {
  if (section.status === "ready" && !section.data.length) return null;
  return (
    <section aria-labelledby="home-playlists-heading">
      <CollectionHeading
        id="home-playlists-heading"
        title="Playlists to study"
        action="Browse playlists"
        href="/library/playlists"
      />
      {section.status === "unavailable" ? (
        <HomeSectionUnavailable label="Playlists" />
      ) : (
        <div className={styles.playlistGrid}>
          {section.data.map((playlist) => (
            <HomePlaylistCard key={playlist.id} playlist={playlist} />
          ))}
        </div>
      )}
    </section>
  );
}

export function HomeMomentSection({
  section,
}: {
  section: HomeSection<HomeScenarioCard[]>;
}) {
  if (section.status === "ready" && !section.data.length) return null;
  return (
    <section aria-labelledby="home-moments-heading">
      <CollectionHeading
        id="home-moments-heading"
        title="Explore moments"
        action="Browse scenarios"
        href="/library"
      />
      {section.status === "unavailable" ? (
        <HomeSectionUnavailable label="More moments" />
      ) : (
        <div className={styles.momentGrid}>
          {section.data.map((moment) => (
            <HomeMomentCard key={moment.id} moment={moment} />
          ))}
        </div>
      )}
    </section>
  );
}

function HomePlayerCard({ group }: { group: HomePlayerGroup }) {
  return (
    <article className={`${styles.card} ${styles.player}`}>
      <div className={styles.identity}>
        <h3>
          <Link href={`/library/players/${group.player.id}`} prefetch={false}>
            {group.player.displayName}
          </Link>
        </h3>
        <p>
          {group.scenarioCount}{" "}
          {group.scenarioCount === 1 ? "scenario" : "scenarios"}
        </p>
      </div>
      <LinkArrow diagonal size={23} />
    </article>
  );
}

function HomePlaylistCard({ playlist }: { playlist: PlaylistPreview }) {
  const href = `/library/playlists/${playlist.id}`;
  const count = `${playlist.itemCount} ${playlist.itemCount === 1 ? "decision" : "decisions"}`;
  return (
    <article className={`${styles.card} ${styles.playlist}`}>
      <div>
        <p className={feature.label}>
          {playlist.credit.kind === "editorial"
            ? "Curated playlist"
            : "Creator playlist"}
        </p>
        <h3>
          <PreviewLink href={href}>{playlist.title}</PreviewLink>
        </h3>
        <p className={feature.metadata}>{playlist.description}</p>
      </div>
      <div className={styles.details}>
        <PreviewLink
          className={styles.link}
          href={href}

          aria-label={`${count}: ${playlist.title}`}
        >
          {count} <LinkArrow animated />
        </PreviewLink>
        <small>By {playlist.credit.displayName}</small>
        <ul aria-label="Included players">
          {playlist.players.map((player) => (
            <li key={player.id}>
              <Link
                className={styles.link}
                href={`/library/players/${player.id}?view=playlists`}
                prefetch={false}
              >
                {player.displayName} <LinkArrow diagonal animated />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </article>
  );
}

function HomeSectionUnavailable({ label }: { label: string }) {
  return (
    <div className={styles.notice}>
      <p>{label} couldn’t load. Try again in a moment.</p>
      <a href="/" className={styles.link}>
        Retry {label.toLowerCase()} <LinkArrow animated />
      </a>
    </div>
  );
}
