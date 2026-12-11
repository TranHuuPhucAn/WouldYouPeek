import Link from "next/link";
import type { HomeViewer } from "./HomePageView";
import styles from "./home.module.css";

export function HomeCreatorInvitation({ viewer }: { viewer: HomeViewer }) {
  const destination = !viewer
    ? {
        href: "/sign-up?returnTo=%2Faccount",
        label: "Get started as a creator",
      }
    : !viewer.emailVerified
      ? { href: "/check-email?returnTo=%2Faccount", label: "Verify your email" }
      : viewer.role === "creator"
        ? { href: "/creator", label: "Open Creator" }
        : { href: "/account", label: "Create your own scenarios" };
  return (
    <section
      className={styles.creatorInvitation}
      aria-labelledby="home-creator-heading"
    >
      <div>
        <p className={styles.kicker}>BRING YOUR PERSPECTIVE</p>
        <h2 id="home-creator-heading">Have a moment worth studying?</h2>
        <p>
          {viewer && !viewer.emailVerified
            ? "Verify your email to play, save progress, and start creating."
            : "Turn a decision into a scenario. Put your lessons together in a playlist."}
        </p>
      </div>
      <Link
        href={destination.href}
        prefetch={false}
        className="button button-secondary"
      >
        {destination.label} <span aria-hidden="true">↗</span>
      </Link>
    </section>
  );
}
