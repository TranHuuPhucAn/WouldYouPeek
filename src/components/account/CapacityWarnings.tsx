"use client";
import { useActionState, useEffect, useState } from "react";
import { restoreWarnings, retryWarnings } from "@/app/account/restore-warnings";
import styles from "./Account.module.css";
import { Toast } from "@/components/Toast";

export function CapacityWarnings({
  automatic,
  viewerId,
}: {
  automatic: boolean | null;
  viewerId: string;
}) {
  const [replacement, setReplacement] = useState(automatic);
  useEffect(() => setReplacement(automatic), [automatic]);
  const [message, submit, pending] = useActionState(async () => {
    try {
      if (replacement === null) {
        setReplacement(await retryWarnings(viewerId));
        return null;
      }
      const error = await restoreWarnings(viewerId);
      if (error) return { error };
      setReplacement(false);
      return { success: "Session limit warnings restored." };
    } catch {
      return replacement === null
        ? null
        : { error: "We couldn’t confirm the change. Please try again." };
    }
  }, null);

  return (
    <section className={styles.panel} aria-labelledby="practice-preferences">
      <h2 id="practice-preferences" tabIndex={-1}>
        Practice preferences
      </h2>
      <div className={styles.row}>
        <h3>Session limit warnings</h3>
        {replacement !== null && (
          <span className={replacement ? styles.attention : styles.success}>
            {replacement ? "Off" : "On"}
          </span>
        )}
      </div>
      {replacement === null ? (
        <form className={styles.row} action={submit}>
          <p role="alert" className={styles.error}>
            We couldn’t load your session limit warnings.
          </p>
          <button
            className="secondary-action"
            disabled={pending}
            aria-busy={pending}
          >
            Retry
          </button>
        </form>
      ) : (
        <div className={styles.row}>
          <p>
            {replacement
              ? "At 50 unfinished sessions, starting a new session automatically deletes your oldest unfinished session and its saved choices."
              : "At 50 unfinished sessions, we’ll ask before deleting your oldest unfinished session and its saved choices to make room for a new one."}
          </p>
          {replacement && (
            <form action={submit}>
              <button
                className="secondary-action"
                disabled={pending}
                aria-busy={pending}
              >
                Restore warnings
              </button>
            </form>
          )}
        </div>
      )}
      {message?.error && (
        <p role="alert" className={styles.error}>
          {message.error}
        </p>
      )}
      {message?.success && (
        <Toast
          message={message.success}
          returnFocus={() =>
            document.getElementById("practice-preferences")?.focus()
          }
        />
      )}
    </section>
  );
}
