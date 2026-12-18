"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import styles from "./PageHero.module.css";

// Remember entrances only for the lifetime of this document. A reload starts fresh.
const enteredPages = new Set<string>();

export function HeroHeader({
  className,
  children,
  entranceKey,
}: {
  className: string;
  children: ReactNode;
  entranceKey?: string;
}) {
  const header = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const path = entranceKey ?? window.location.pathname;
    header.current?.toggleAttribute("data-returning", enteredPages.has(path));
    enteredPages.add(path);
  }, [entranceKey]);

  return (
    <header ref={header} className={`product-hero ${className}`}>
      {children}
    </header>
  );
}

export function PageHero({
  title,
  description,
  entranceKey,
}: {
  title: string;
  description: string;
  entranceKey?: string;
}) {
  return (
    <HeroHeader className={styles.hero} entranceKey={entranceKey}>
      <h1>
        {title}
        <span aria-hidden="true">.</span>
      </h1>
      <p>{description}</p>
    </HeroHeader>
  );
}
