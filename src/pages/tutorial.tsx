import { useEffect, useRef } from "react";
import Head from "next/head";
import { SiteHeader } from "@/components/navigation/SiteHeader";
import { captureSize, stops } from "@/components/tutorial/stops";
import styles from "./tutorial.module.css";

function DebriefScroll({ video, alt }: { video: string; alt: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const player = ref.current;
    if (
      !player ||
      !("IntersectionObserver" in window) ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          void player.play().catch(() => {});
          observer.disconnect();
        }
      },
      { threshold: 0.5 },
    );
    observer.observe(player);
    return () => observer.disconnect();
  }, []);
  return (
    <video
      ref={ref}
      controls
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

export function getStaticProps() {
  return {
    props: { indexable: process.env.WYP_RELEASE_ENVIRONMENT === "production" },
  };
}

export default function Tutorial({ indexable }: { indexable: boolean }) {
  return (
    <div className="app-shell" lang="en">
      <Head>
        <title>Tutorial · Would You Peek?</title>
        {!indexable && <meta name="robots" content="noindex,nofollow" />}
      </Head>
      <SiteHeader viewer={null} tutorial />
      <main className="page-shell">
        <header className="page-heading">
          <h1>Tutorial</h1>
          <p>Utility before the next fight · TenZ as Clove on Bind</p>
        </header>
        {stops.map((stop, index) => (
          <section key={stop.title} className={styles.stop}>
            <div className={styles.caption}>
              <p className={styles.counter}>
                Stop {index + 1} of {stops.length}
              </p>
              <h2>{stop.title}</h2>
              {stop.caption && <p>{stop.caption}</p>}
            </div>
            {stop.image && (
              <div className={styles.picture}>
                <img
                  src={`/tutorial/${stop.image}`}
                  alt={stop.alt}
                  width={captureSize.width}
                  height={captureSize.height}
                  loading={index === 0 ? "eager" : "lazy"}
                />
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
              </div>
            )}
            {stop.showCloseUp && (
              <div
                className={styles.detail}
                role="region"
                aria-label={`Close-up of ${stop.title}`}
                tabIndex={0}
              >
                <svg
                  aria-hidden="true"
                  width={stop.highlight.width}
                  height={stop.highlight.height}
                  viewBox={`${stop.highlight.x} ${stop.highlight.y} ${stop.highlight.width} ${stop.highlight.height}`}
                >
                  <image
                    href={`/tutorial/${stop.image}`}
                    width={captureSize.width}
                    height={captureSize.height}
                  />
                </svg>
              </div>
            )}
            {stop.video && <DebriefScroll video={stop.video} alt={stop.alt} />}
          </section>
        ))}
      </main>
    </div>
  );
}
