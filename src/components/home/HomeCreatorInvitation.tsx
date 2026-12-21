import Link from "next/link";
import { LinkArrow } from "@/components/navigation/LinkArrow";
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
      <h2 id="home-creator-heading">Have a moment worth studying?</h2>
      <p>
        {viewer && !viewer.emailVerified
          ? "Verify your email to play, save progress, and start creating."
          : "Turn a decision into a scenario. Put your lessons together in a playlist."}
      </p>
      <div className={styles.actions}>
        <Link href={destination.href} prefetch={false} className="primary-action">
          {destination.label}
          <LinkArrow diagonal />
        </Link>
      </div>
    </section>
  );
}
