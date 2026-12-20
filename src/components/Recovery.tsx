import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./Recovery.module.css";

export function Recovery({
  title,
  description,
  children,
  failed,
  inline,
}: {
  title: string;
  description: string;
  children: ReactNode;
  failed?: boolean;
  inline?: boolean;
}) {
  const Container = inline ? "section" : "main";
  const Heading = inline ? "h2" : "h1";
  return (
    <Container className={`product ${styles.recovery}`}>
      <div role={failed ? "alert" : undefined}>
        <Heading tabIndex={-1}>{title}</Heading>
        <p>{description}</p>
      </div>
      <div className={styles.actions}>
        {children}
        <Link className={styles.help} href="/help">
          Get help
        </Link>
      </div>
    </Container>
  );
}
