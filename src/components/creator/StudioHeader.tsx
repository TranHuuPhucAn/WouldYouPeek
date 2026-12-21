import type { ReactNode } from "react";
import { PageHero } from "@/components/PageHero";
import { CreatorSectionNav, type CreatorSection } from "./CreatorSectionNav";
import styles from "./studio.module.css";

export function StudioHeader({
  active,
  children,
}: {
  active?: CreatorSection;
  children?: ReactNode;
}) {
  return (
    <>
      <PageHero
        title="Creator Studio"
        description="Create, review and publish scenarios and playlists."
        entranceKey="/creator"
      />
      {(active || children) && (
        <div className={styles.toolbar}>
          {active && <CreatorSectionNav active={active} />}
          {children}
        </div>
      )}
    </>
  );
}
