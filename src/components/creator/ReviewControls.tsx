"use client";

import { useState, type ReactNode } from "react";
import { ConfirmationDialog } from "@/components/ConfirmationDialog";
import styles from "./Review.module.css";

export function ReviewChecklist<Key extends string>({
  keys,
  labels,
  checklist,
  onChange,
  onReview,
  disabled,
  reviewed,
  pending,
  children,
}: {
  keys: readonly Key[];
  labels: Record<Key, string>;
  checklist: Record<Key, boolean>;
  onChange: (value: Record<Key, boolean>) => void;
  onReview: () => void;
  disabled: boolean;
  reviewed: boolean;
  pending: boolean;
  children: ReactNode;
}) {
  const count = keys.filter((key) => checklist[key]).length;
  return (
    <section className={styles.panel}>
      <div className={styles.row}>
        <h2>Editorial review</h2>
        <span role="status" className={styles.success}>
          {count} of {keys.length} checked
        </span>
      </div>
      <p>{children}</p>
      <fieldset
        className={styles.checks}
        disabled={disabled || pending || reviewed}
      >
        <legend className="sr-only">Confirm your review</legend>
        {keys.map((key) => (
          <label key={key}>
            <input
              type="checkbox"
              checked={checklist[key]}
              onChange={(event) =>
                onChange({ ...checklist, [key]: event.target.checked })
              }
            />
            <span>{labels[key]}</span>
          </label>
        ))}
      </fieldset>
      <button
        type="button"
        className={reviewed ? "secondary-action" : "primary-action"}
        disabled={disabled || pending || reviewed || count !== keys.length}
        aria-busy={pending}
        onClick={onReview}
      >
        {reviewed ? "This revision is reviewed" : "Mark reviewed"}
      </button>
    </section>
  );
}

export function UnpublishButton({
  kind,
  disabled,
  onConfirm,
  children,
}: {
  kind: "playlist" | "scenario";
  disabled: boolean;
  onConfirm: () => void;
  children: ReactNode;
}) {
  const [opener, setOpener] = useState<HTMLButtonElement | null>(null);
  return (
    <>
      <button
        type="button"
        className={`secondary-action ${styles.destructive}`}
        disabled={disabled}
        onClick={(event) => setOpener(event.currentTarget)}
      >
        Unpublish {kind}
      </button>
      {opener && (
        <ConfirmationDialog
          title={`Unpublish ${kind}?`}
          description={children}
          returnFocus={opener}
          onDismiss={() => setOpener(null)}
        >
          <button
            className="secondary-action"
            type="button"
            onClick={() => setOpener(null)}
          >
            Cancel
          </button>
          <button
            type="button"
            className={`secondary-action ${styles.destructive}`}
            disabled={disabled}
            onClick={() => {
              setOpener(null);
              onConfirm();
            }}
          >
            Confirm unpublish
          </button>
        </ConfirmationDialog>
      )}
    </>
  );
}
