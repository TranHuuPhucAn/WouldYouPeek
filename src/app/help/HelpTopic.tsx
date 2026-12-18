"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import styles from "./help.module.css";

export function HelpTopic({
  id,
  title,
  children,
  initiallyOpen = false,
}: {
  id: string;
  title: string;
  children: ReactNode;
  initiallyOpen?: boolean;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    function followLink() {
      if (window.location.hash !== `#${id}`) return;
      setOpen(true);
      button.current?.focus();
    }
    followLink();
    window.addEventListener("hashchange", followLink);
    return () => window.removeEventListener("hashchange", followLink);
  }, [id]);

  return (
    <section className={styles.topic}>
      <div className={styles.row}>
        <h2>
          <button
            id={id}
            ref={button}
            type="button"
            aria-expanded={open}
            aria-controls={`${id}-content`}
            onClick={() => setOpen(!open)}
          >
            {title}
            <svg
              aria-hidden="true"
              width="20"
              height="20"
              viewBox="0 0 20 20"
              stroke="currentColor"
              strokeWidth="1.6"
            >
              <path d="M2 10h16" />
              {!open && <path d="M10 2v16" />}
            </svg>
          </button>
        </h2>
        <a
          href={`#${id}`}
          aria-label={`Link to ${title}`}
          onClick={() => setOpen(true)}
        >
          <svg
            aria-hidden="true"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth="1.7"
            fill="none"
            strokeLinecap="round"
          >
            <path d="m9 15 6-6M10 7l3-3a5 5 0 0 1 7 7l-3 3M14 17l-3 3a5 5 0 0 1-7-7l3-3" />
          </svg>
        </a>
      </div>
      <div id={`${id}-content`} hidden={!open} className={styles.answer}>
        {children}
      </div>
    </section>
  );
}
