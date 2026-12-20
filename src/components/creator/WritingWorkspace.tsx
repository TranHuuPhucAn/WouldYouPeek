import { useState, useSyncExternalStore, type ReactNode } from "react";
import styles from "./writing.module.css";

const phone = "(max-width: 50rem)";

function subscribe(update: () => void) {
  const query = window.matchMedia?.(phone);
  query?.addEventListener("change", update);
  return () => query?.removeEventListener("change", update);
}

export function WritingWorkspace({
  children: [fields, preview],
  stopReplay,
}: {
  children: [ReactNode, ReactNode];
  stopReplay?: () => void;
}) {
  const narrow = useSyncExternalStore(
    subscribe,
    () => window.matchMedia?.(phone).matches ?? false,
    () => false,
  );
  const [previewing, setPreviewing] = useState(false);
  return (
    <div className={styles.workspace} data-narrow={narrow}>
      {narrow && (
        <div className={styles.switcher} role="group" aria-label="Writing view">
          <button
            type="button"
            aria-pressed={!previewing}
            onClick={() => {
              stopReplay?.();
              setPreviewing(false);
            }}
          >
            Edit
          </button>
          <button
            type="button"
            aria-pressed={previewing}
            onClick={() => setPreviewing(true)}
          >
            Preview
          </button>
        </div>
      )}
      {(!narrow || !previewing) && fields}
      {(!narrow || previewing) && preview}
    </div>
  );
}
