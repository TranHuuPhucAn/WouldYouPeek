"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import styles from "./SaveToolbar.module.css";
import { Toast } from "@/components/Toast";

function useLeaveWarning(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const { signal } = controller;
    function confirmLeave(event: Event) {
      if (
        !window.confirm(
          "Leave with unsaved changes? Only your last saved draft will be available.",
        )
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    window.addEventListener(
      "beforeunload",
      (event) => {
        event.preventDefault();
        event.returnValue = "";
      },
      { signal },
    );
    document.addEventListener(
      "click",
      (event) => {
        const link =
          event.target instanceof Element && event.target.closest("a[href]");
        if (
          !(link instanceof HTMLAnchorElement) ||
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey ||
          link.target === "_blank" ||
          link.hasAttribute("download") ||
          link.origin !== location.origin ||
          link.pathname === location.pathname
        )
          return;
        confirmLeave(event);
      },
      { capture: true, signal },
    );
    // Back and Forward within the App Router don't unload the document.
    window.navigation?.addEventListener(
      "navigate",
      (event) => {
        if (
          event.cancelable &&
          event.navigationType === "traverse" &&
          event.destination.sameDocument &&
          !event.hashChange
        )
          confirmLeave(event);
      },
      { signal },
    );
    return () => controller.abort();
  }, [active]);
}

export function SaveToolbar({
  revision,
  savedAt,
  dirty,
  pending,
  unconfirmed,
  conflict,
  canSave,
  onSave,
  reviewHref,
  kind,
}: {
  revision: number;
  savedAt: string;
  dirty: boolean;
  pending: boolean;
  unconfirmed: boolean;
  conflict: boolean;
  canSave: boolean;
  onSave: () => void;
  reviewHref?: string;
  kind: "playlist" | "scenario";
}) {
  const blocked = pending || unconfirmed || dirty || conflict;
  useLeaveWarning(blocked);
  const toolbar = useRef<HTMLElement>(null);
  const [submitted, setSubmitted] = useState<number>();
  useEffect(() => {
    if (conflict || (submitted !== undefined && revision > submitted && dirty))
      setSubmitted(undefined);
  }, [conflict, dirty, revision, submitted]);
  const [time, setTime] = useState<Intl.DateTimeFormat>();
  useEffect(() => {
    setTime(
      new Intl.DateTimeFormat(undefined, {
        hour: "numeric",
        minute: "2-digit",
      }),
    );
    if (typeof ResizeObserver === "undefined") return;
    const element = toolbar.current!;
    const root = document.documentElement;
    const size = new ResizeObserver(() => {
      root.style.setProperty("--save-height", element.offsetHeight + "px");
    });
    size.observe(element);
    return () => {
      size.disconnect();
      root.style.removeProperty("--save-height");
    };
  }, []);
  const date = new Date(savedAt);
  const reviewLabel = `Review saved ${kind}`;
  const review = (
    <span>
      Review<span className={styles.detail}> saved {kind}</span>
    </span>
  );
  return (
    <>
      <section
        ref={toolbar}
        tabIndex={-1}
        className={styles.toolbar}
        aria-label="Draft actions"
      >
        <div className={styles.info} role="status">
          <strong data-attention={blocked}>
            {pending
              ? "Saving draft…"
              : conflict
                ? "Save conflict"
                : unconfirmed
                  ? "Save confirmation pending."
                  : dirty
                    ? "Unsaved changes"
                    : "All changes saved."}
          </strong>
          <span>
            Revision {revision} ·{" "}
            <time dateTime={savedAt} title={date.toISOString()}>
              {time?.format(date) ?? date.toUTCString()}
            </time>
          </span>
        </div>
        <div className={styles.actions}>
          {reviewHref && !blocked ? (
            <Link
              className="secondary-action"
              prefetch={false}
              aria-label={reviewLabel}
              href={reviewHref}
            >
              {review}
            </Link>
          ) : (
            <button
              className="secondary-action"
              type="button"
              aria-label={reviewLabel}
              disabled
            >
              {review}
            </button>
          )}
          <button
            type="button"
            className="primary-action"
            aria-busy={pending}
            disabled={
              pending || conflict || (!unconfirmed && (!dirty || !canSave))
            }
            onClick={() => {
              setSubmitted(revision);
              onSave();
            }}
          >
            {unconfirmed && !pending ? "Retry the same save" : "Save draft"}
          </button>
        </div>
      </section>
      {submitted !== undefined && revision > submitted && !blocked && (
        <Toast
          key={revision}
          message="Draft saved."
          returnFocus={() => toolbar.current?.focus()}
        />
      )}
    </>
  );
}
