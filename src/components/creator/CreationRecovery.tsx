import { useState } from "react";
import { ConfirmationDialog } from "@/components/ConfirmationDialog";
import {
  clearCreation,
  labels,
  steps,
  type ScenarioCreationState,
} from "./creation-storage";
import styles from "./creation.module.css";

export function CreationRecovery({
  work,
  storageKey,
  onContinue,
  onDiscard,
}: {
  work: ScenarioCreationState;
  storageKey: string;
  onContinue: () => void;
  onDiscard: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState(false);
  const title = work.draft.title.trim() || "Untitled scenario";
  function discard() {
    setConfirm(false);
    try {
      clearCreation(storageKey, work.requestId);
      onDiscard();
    } catch {
      setError(true);
    }
  }
  return (
    <section className={styles.recovery} aria-label="Unfinished scenario">
      <div>
        <p>Saved in this browser</p>
        <h2>{title}</h2>
        <p>
          Step {steps.indexOf(work.section) + 1} of {steps.length} ·{" "}
          {labels[work.section]}
        </p>
      </div>
      <div className={styles.actions}>
        <button className="primary-action" onClick={onContinue}>
          Continue editing
        </button>
        <button className={styles.discard} onClick={() => setConfirm(true)}>
          Discard local work
        </button>
      </div>
      {error && (
        <p role="alert">
          Couldn’t discard local work. Check your browser’s storage settings and
          try again.
        </p>
      )}
      {confirm && (
        <ConfirmationDialog
          title="Discard local work?"
          description={
            <>
              This permanently removes your unfinished work on{" "}
              <strong>{title}</strong> from this browser. Your private drafts
              stay unchanged.
            </>
          }
          onDismiss={() => setConfirm(false)}
        >
          <button
            type="button"
            className="secondary-action"
            onClick={() => setConfirm(false)}
          >
            Cancel
          </button>
          <button type="button" className={styles.confirm} onClick={discard}>
            Discard local work
          </button>
        </ConfirmationDialog>
      )}
    </section>
  );
}
