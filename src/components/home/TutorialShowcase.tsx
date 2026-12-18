import Link from "next/link";
import styles from "./showcase.module.css";

function DecisionMark() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <path
        d="M3 11V4h7m12 0h7v7M3 21v7h7m12 0h7v-7M16 9v14M9 16h14"
        strokeWidth="2.5"
      />
    </svg>
  );
}

export function TutorialShowcase() {
  return (
    <Link
      href="/tutorial"
      prefetch={false}
      aria-label="Start the tutorial with TenZ on Bind"
      className={styles.stage}
    >
      <div className={styles.window}>
        <div className={styles.bar}>
          <span className={styles.metadata}>
            <DecisionMark />
            TenZ on Bind <small>Clove · Round 11</small>
          </span>
          <span className={styles.steps}>
            <span>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="m4 13 5 5L20 6" />
              </svg>
              Watch
            </span>
            <span className={styles.current}>
              <DecisionMark />
              Decide
            </span>
            <span>Review</span>
          </span>
        </div>
        <div className={styles.practice}>
          <div className={styles.screen}>
            {/* Crop to the gameplay inside the 1280 × 900 public Tutorial capture. */}
            <svg
              role="img"
              aria-label="TenZ reloading on A Short as his team enters A on Bind."
              viewBox="65 46 735 647"
              preserveAspectRatio="xMidYMid slice"
            >
              <image href="/tutorial/decision.png" width="1280" height="900" />
            </svg>
            <span className={styles.controls}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M8 5v14m8-14v14" strokeWidth="4" />
              </svg>
              Paused for your decision
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5" />
              </svg>
            </span>
          </div>
          <div className={styles.question}>
            <span className={styles.eyebrow}>Your move</span>
            <strong>
              You are finishing your reload while your team takes A. What do you
              do next?
            </strong>
            <span className={styles.choice}>
              Throw Meddle toward site cover, then ready the rifle
            </span>
            <span className={styles.choice}>
              Keep the rifle ready and cover the next contact
            </span>
            <span className={styles.choice}>
              Advance with a teammate and retain Meddle
            </span>
            <span className={styles.lock}>
              Lock in your call
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 12h16m-7-7 7 7-7 7" />
              </svg>
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
}
