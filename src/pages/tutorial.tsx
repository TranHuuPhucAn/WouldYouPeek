import {
  type CSSProperties,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import Head from "next/head";
import Link from "next/link";
import { SiteHeader } from "@/components/navigation/SiteHeader";
import { captureSize, stops } from "@/components/tutorial/stops";
import styles from "./tutorial.module.css";

const takeaway = "/tutorial/reasoning.jpg";

function DebriefScroll({
  video,
  alt,
  onFinish,
}: {
  video: string;
  alt: string;
  onFinish: () => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const player = ref.current;
    if (
      !player ||
      !("IntersectionObserver" in window) ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      onFinish();
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          void player.play().catch(onFinish);
          observer.disconnect();
        }
      },
      { threshold: 0.5 },
    );
    observer.observe(player);
    return () => observer.disconnect();
  }, [onFinish]);
  return (
    <video
      ref={ref}
      poster={takeaway}
      onEnded={onFinish}
      onError={onFinish}
      muted
      playsInline
      preload="metadata"
      width={captureSize.width}
      height={captureSize.height}
      src={`/tutorial/${video}`}
      aria-label={alt}
    />
  );
}

function hasLoaded(image: HTMLImageElement | null) {
  return image?.complete && image.naturalWidth > 0;
}

function CloseUp({
  stop,
  pictureReady,
}: {
  stop: Extract<(typeof stops)[number], { image: string }>;
  pictureReady: boolean;
}) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div
      className={styles.detail}
      style={{
        visibility: pictureReady && loaded ? "visible" : "hidden",
      }}
      role="region"
      aria-label={`Close-up of ${stop.title}`}
      tabIndex={0}
    >
      <div
        className={styles.crop}
        style={{ width: stop.highlight.width, height: stop.highlight.height }}
      >
        <img
          alt=""
          ref={(node) => {
            if (hasLoaded(node)) setLoaded(true);
          }}
          src={`/tutorial/${stop.image}`}
          onLoad={() => setLoaded(true)}
          width={captureSize.width}
          height={captureSize.height}
          style={{ left: -stop.highlight.x, top: -stop.highlight.y }}
        />
      </div>
    </div>
  );
}

export function getStaticProps() {
  return {
    props: { indexable: process.env.WYP_RELEASE_ENVIRONMENT === "production" },
  };
}

export default function Tutorial({ indexable }: { indexable: boolean }) {
  const [index, setIndex] = useState(0);
  const [showTakeaway, setShowTakeaway] = useState(false);
  const finishDebrief = useCallback(() => setShowTakeaway(true), []);
  const stop = stops[index];
  const alt = stop.video && showTakeaway ? stop.stillAlt : stop.alt;
  const [readyImages, setReadyImages] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const pictureReady = !!stop.image && readyImages.has(stop.image);
  const images = new Set(readyImages);
  if (stop.image) images.add(stop.image);
  if (pictureReady) {
    const upcoming = stops
      .slice(index + 1)
      .find((item) => item.image && item.image !== stop.image);
    if (upcoming?.image) images.add(upcoming.image);
  }
  function markReady(image: string) {
    setReadyImages((ready) =>
      ready.has(image) ? ready : new Set(ready).add(image),
    );
  }
  const move = useCallback(
    (direction: -1 | 1) => {
      if (stop.video) finishDebrief();
      setIndex((current) =>
        Math.max(0, Math.min(current + direction, stops.length - 1)),
      );
    },
    [stop.video, finishDebrief],
  );
  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      )
        return;
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
      event.preventDefault();
      move(event.key === "ArrowRight" ? 1 : -1);
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [move]);
  return (
    <div className="app-shell" lang="en">
      <Head>
        <title>Tutorial · Would You Peek?</title>
        {!indexable && <meta name="robots" content="noindex,nofollow" />}
      </Head>
      <SiteHeader viewer={null} tutorial />
      <main className={styles.walkthrough}>
        <header className="page-heading">
          <h1>Tutorial</h1>
          <p>Utility before the next fight · TenZ as Clove on Bind</p>
        </header>

        <section className={styles.stop}>
          <div className={styles.caption} aria-live="polite" aria-atomic="true">
            <p className={styles.counter}>
              Stop {index + 1} of {stops.length}
            </p>
            <h2>{stop.title}</h2>
            {stop.caption && <p>{stop.caption}</p>}
            {index === stops.length - 1 && (
              <div className={styles.closingActions}>
                <button
                  type="button"
                  className="button"
                  onClick={() => move(-1)}
                >
                  Back
                </button>
                <Link href="/library" className="button button-primary">
                  Explore
                </Link>
              </div>
            )}
          </div>
          <div
            className={styles.mediaRow}
            style={
              {
                "--capture-ratio": captureSize.width / captureSize.height,
              } as CSSProperties
            }
            hidden={!stop.image && !stop.video}
          >
            <button
              type="button"
              className={styles.picture}
              onClick={() => move(1)}
              aria-label={`Advance to next stop. ${alt}`}
            >
              {[...images].map((image) => (
                <img
                  key={image}
                  src={`/tutorial/${image}`}
                  alt={image === stop.image ? stop.alt : ""}
                  hidden={image !== stop.image || !pictureReady}
                  width={captureSize.width}
                  height={captureSize.height}
                  onLoad={() => markReady(image)}
                  ref={(node) => {
                    if (hasLoaded(node) && !readyImages.has(image))
                      markReady(image);
                  }}
                />
              ))}
              {stop.image && pictureReady && (
                <span
                  aria-hidden="true"
                  className={styles.highlight}
                  style={{
                    left: `${(stop.highlight.x / captureSize.width) * 100}%`,
                    top: `${(stop.highlight.y / captureSize.height) * 100}%`,
                    width: `${(stop.highlight.width / captureSize.width) * 100}%`,
                    height: `${(stop.highlight.height / captureSize.height) * 100}%`,
                  }}
                >
                  <b>{index + 1}</b>
                </span>
              )}
              {stop.video &&
                (showTakeaway ? (
                  <img
                    src={takeaway}
                    alt={stop.stillAlt}
                    width={captureSize.width}
                    height={captureSize.height}
                  />
                ) : (
                  <DebriefScroll
                    video={stop.video}
                    alt={stop.alt}
                    onFinish={finishDebrief}
                  />
                ))}
            </button>
            <button
              type="button"
              className={styles.previous}
              aria-label="Previous stop"
              disabled={index === 0}
              onClick={() => move(-1)}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <path d="M21 12H3m8-8-8 8 8 8" />
              </svg>
            </button>
            <button
              type="button"
              className={styles.next}
              aria-label="Next stop"
              disabled={index === stops.length - 1}
              onClick={() => move(1)}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <path d="M3 12h18m-8-8 8 8-8 8" />
              </svg>
            </button>
          </div>
          {stop.showCloseUp && (
            <CloseUp key={stop.image} stop={stop} pictureReady={pictureReady} />
          )}
        </section>
      </main>
    </div>
  );
}
