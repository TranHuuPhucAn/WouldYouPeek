"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BrandMark } from "./navigation/BrandMark";
import styles from "./SiteFooter.module.css";

export function SiteFooter() {
  const home = usePathname() === "/";
  const BrandLink = home ? "a" : Link;
  return (
    <footer className={`product ${styles.footer}`}>
      <BrandLink href={home ? "#top" : "/"} className={styles.brand}>
        <BrandMark size={24} />
        Would You Peek?
      </BrandLink>
      <span>Make the call. Then learn why.</span>
      <nav aria-label="Help and information">
        <Link href="/help" prefetch={false}>
          Help
        </Link>
        <Link href="/privacy" prefetch={false}>
          Privacy
        </Link>
      </nav>
    </footer>
  );
}
