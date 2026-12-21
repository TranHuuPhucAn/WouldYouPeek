"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import styles from "./studio.module.css";

const sections = {
  Scenarios: "/creator",
  Playlists: "/creator/playlists",
  Videos: "/creator/videos",
};
export type CreatorSection = keyof typeof sections;

export function CreatorSectionNav({ active }: { active: CreatorSection }) {
  return (
    <nav className={styles.tabs} aria-label="Creator sections">
      {Object.entries(sections).map(([label, href]) => (
        <Link
          key={href}
          href={href}
          aria-current={active === label ? "page" : undefined}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}

export function CreatorEditorNav() {
  const path = usePathname() ?? "";
  if (/^\/creator\/playlists\/[^/]+\/?$/.test(path)) return null;
  if (
    !path.startsWith("/creator/scenarios/") &&
    !path.startsWith("/creator/playlists/")
  )
    return null;
  return (
    <div className="product page-shell creator-navigation-shell">
      <CreatorSectionNav
        active={
          path.startsWith("/creator/playlists/") ? "Playlists" : "Scenarios"
        }
      />
    </div>
  );
}
