import { useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import styles from "./writing.module.css";

export type PreviewRecording =
  | { kind: "youtube"; videoId: string }
  | { kind: "uploaded-video"; assetId: string };

export function previewAccess(recording: PreviewRecording) {
  return recording.kind === "uploaded-video"
    ? { kind: "creator-asset" as const, assetId: recording.assetId }
    : undefined;
}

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
  const workspace = useRef<HTMLDivElement>(null);
  function switchView(next: boolean) {
    if (next === previewing) return;
    if (!next) stopReplay?.();
    setPreviewing(next);
    workspace.current?.scrollIntoView?.({ block: "start" });
  }
  return (
    <div ref={workspace} className={styles.workspace} data-narrow={narrow}>
      {narrow && (
        <div className={styles.switcher} role="group" aria-label="Writing view">
          <button
            type="button"
            aria-pressed={!previewing}
            onClick={() => switchView(false)}
          >
            Edit
          </button>
          <button
            type="button"
            aria-pressed={previewing}
            onClick={() => switchView(true)}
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
