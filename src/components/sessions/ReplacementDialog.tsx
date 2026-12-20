"use client";
import Link from "next/link";
import type { SessionSummary } from "@/contracts/session";
import { ConfirmationDialog } from "@/components/ConfirmationDialog";

export function ReplacementDialog({
  session,
  onContinue,
  onDismiss,
  returnFocus,
}: {
  session: SessionSummary;
  onContinue: (remember: boolean) => void;
  onDismiss: () => void;
  returnFocus?: Element | null;
}) {
  return (
    <ConfirmationDialog
      title="Replace your oldest run?"
      description={
        <>
          <p>
            You have 50 unfinished runs. Continuing{" "}
            <strong>permanently deletes</strong> “{session.title}”, started{" "}
            <time dateTime={session.createdAt}>
              {new Date(session.createdAt).toLocaleString()}
            </time>
            , and its {session.answeredCount} saved{" "}
            {session.answeredCount === 1 ? "choice" : "choices"}.
          </p>
          <p>
            Turning off this warning allows automatic replacement at the limit
            across your account. Restore warnings in Account settings.
          </p>
        </>
      }
      returnFocus={returnFocus}
      onDismiss={onDismiss}
    >
      <Link onNavigate={onDismiss} href="/history" className="secondary-action">
        To History
      </Link>
      <button
        type="button"
        className="primary-action"
        onClick={() => onContinue(false)}
      >
        Continue
      </button>
      <button
        type="button"
        className="secondary-action"
        onClick={() => onContinue(true)}
      >
        Continue and do not warn me again
      </button>
    </ConfirmationDialog>
  );
}
