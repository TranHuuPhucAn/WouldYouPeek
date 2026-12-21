"use client";
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import styles from "./CollectionRow.module.css";

function focusCard(card: Element | null, options?: FocusOptions) {
  card?.querySelector<HTMLElement>("a,button:not(:disabled)")?.focus(options);
}

function bounds(track: HTMLDivElement) {
  const first = track.firstElementChild;
  const width = first?.getBoundingClientRect().width ?? 0;
  const css = getComputedStyle(track);
  const step = width + parseFloat(css.columnGap);
  const inset = parseFloat(css.scrollPaddingLeft);
  const remaining = track.scrollWidth - track.clientWidth - track.scrollLeft;
  return { step, inset, remaining };
}

export function CollectionRow({
  title,
  count,
  kind,
  action,
  scrollPosition,
  itemName: name,
  children,
  loadMore: requestPage,
  pending,
  error,
  status,
}: {
  title: string;
  count?: string;
  kind: "scenario" | "playlist";
  action?: ReactNode;
  scrollPosition?: RefObject<number>;
  itemName?: string;
  status: string;
  children: ReactNode;
  pending: boolean;
  error: boolean;
  loadMore?: () => void;
}) {
  const heading = useId(),
    id = useId();
  const track = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ before: false, after: false });
  const [retryIndex, setRetryIndex] = useState<number | null>(null);
  const retry = useRef<HTMLButtonElement>(null);
  const itemName =
    name ?? (kind === "scenario" ? `${title} scenario` : "playlist");
  const loadMore = pending || error ? undefined : requestPage;

  useLayoutEffect(() => {
    if (scrollPosition?.current)
      track.current?.scrollTo({
        left: scrollPosition.current,
        behavior: "instant",
      });
  }, [scrollPosition]);

  useLayoutEffect(() => {
    if (retryIndex === null || pending) return;
    // Preserve focus if the reader moved away while waiting for the retry.
    if (!error && document.activeElement === retry.current) {
      const cards = track.current!.children;
      focusCard(cards.item(Math.min(retryIndex, cards.length - 1)));
    }
    setRetryIndex(null);
  }, [retryIndex, pending, error]);

  function measure() {
    const node = track.current!;
    const before = node.scrollLeft > 1;
    const after = node.scrollWidth - node.clientWidth - node.scrollLeft > 1;
    setEdges((old) =>
      old.before === before && old.after === after ? old : { before, after },
    );
  }

  useLayoutEffect(() => {
    const node = track.current!;
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const resize = new ResizeObserver(measure);
    resize.observe(node);
    if (node.firstElementChild) resize.observe(node.firstElementChild);
    const clips = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          entry.target.toggleAttribute(
            "data-clipped",
            entry.intersectionRatio < 0.99,
          );
      },
      { root: node, threshold: 0.99 },
    );
    for (const card of node.children) clips.observe(card);
    return () => {
      resize.disconnect();
      clips.disconnect();
    };
  }, [children]);

  function move(direction: number) {
    const node = track.current!;
    const { step, inset, remaining } = bounds(node);
    if (direction === 1 && remaining <= 1) {
      loadMore?.();
      return;
    }
    const index = Math.round((node.scrollLeft + inset) / step);
    node.scrollTo({ left: Math.max(0, (index + direction) * step - inset) });
  }

  return (
    <section aria-labelledby={heading} className={styles.collection}>
      <div className={styles.header}>
        <div className={styles.label}>
          <h2 id={heading}>{title}</h2>
          {count && <span>{count}</span>}
        </div>
        {action}
        {(edges.before || edges.after || requestPage) && (
          <div className={styles.controls}>
            <button
              type="button"
              aria-label={`Previous ${itemName}`}
              aria-controls={id}
              aria-disabled={!edges.before}
              onClick={() => edges.before && move(-1)}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <path d="m15 5-7 7 7 7" />
              </svg>
            </button>
            <button
              type="button"
              aria-label={`Next ${itemName}`}
              aria-controls={id}
              aria-disabled={!edges.after && !loadMore}
              onClick={() => move(1)}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <path d="m9 5 7 7-7 7" />
              </svg>
            </button>
          </div>
        )}
      </div>
      <div
        id={id}
        className={styles.track}
        ref={track}
        data-before={edges.before || undefined}
        data-kind={kind}
        data-more={!!requestPage || undefined}
        data-after={edges.after || undefined}
        onScroll={(event) => {
          if (scrollPosition)
            scrollPosition.current = event.currentTarget.scrollLeft;
          measure();
          if (!loadMore) return;
          const { remaining, step } = bounds(event.currentTarget);
          if (remaining < step / 2) loadMore();
        }}
        onFocus={(event) => {
          const node = event.currentTarget;
          const card = event.target.closest("article");
          if (!card) return;
          const box = card.getBoundingClientRect(),
            viewport = node.getBoundingClientRect();
          if (box.left < viewport.left - 1 || box.right > viewport.right + 1) {
            card.scrollIntoView({
              block: "nearest",
              inline: "nearest",
              behavior: "instant",
            });
          }
        }}
        onKeyDown={(event) => {
          if (event.altKey || event.metaKey || event.ctrlKey) return;
          if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
          const card =
            event.target instanceof Element
              ? event.target.closest("article")
              : null;
          if (!card) return;
          event.preventDefault();
          const next =
            event.key === "ArrowRight"
              ? card.nextElementSibling
              : card.previousElementSibling;
          focusCard(next, { preventScroll: true });
        }}
      >
        {children}
      </div>
      <p role="status" className={pending ? "quiet-note" : "sr-only"}>
        {pending ? `Loading more ${kind}s…` : status}
      </p>
      {(error || retryIndex !== null) && (
        <div>
          {error && (
            <p role="alert" className="field-error">
              More {kind}s couldn’t load.
            </p>
          )}
          <button
            type="button"
            className={`secondary-action ${styles.retry}`}
            ref={retry}
            aria-disabled={pending}
            aria-busy={pending}
            onClick={() => {
              if (pending || !requestPage) return;
              setRetryIndex(track.current!.childElementCount);
              requestPage();
            }}
          >
            Retry loading {kind}s
          </button>
        </div>
      )}
    </section>
  );
}
