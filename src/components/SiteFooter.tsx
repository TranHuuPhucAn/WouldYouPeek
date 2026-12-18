"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BrandMark } from "./navigation/BrandMark";
import styles from "./SiteFooter.module.css";

export function SiteFooter() {
  const home = usePathname() === "/";
  const prefetch = home ? false : null;
  return (
    <footer className={home ? styles.home : "site-information-footer"}>
      {home ? (
        <>
          <a href="#top" className={styles.brand}>
            <BrandMark size={24} />
            Would You Peek?
          </a>
          <span>Make the call. Then learn why.</span>
        </>
      ) : (
        <span>Would You Peek? · Make the call.</span>
      )}
      <nav aria-label="Help and information">
        <Link href="/help" prefetch={prefetch}>
          Help
        </Link>
        <Link href="/privacy" prefetch={prefetch}>
          Privacy
        </Link>
      </nav>
    </footer>
  );
}
