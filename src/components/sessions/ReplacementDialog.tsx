"use client";
import Link from "next/link";
import { useEffect, useId, useRef } from "react";
import type { SessionSummary } from "@/contracts/session";

export function ReplacementDialog({
  session,
  onContinue,
  onDismiss,
}: {
  session: SessionSummary;
  onContinue: () => void;
  onDismiss: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const element = dialog.current!;
    if (typeof element.showModal === "function") element.showModal();
    else element.setAttribute("open", "");
    return () => element.close?.();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="session-dialog"
      aria-labelledby={heading}
      onCancel={onDismiss}
    >
      <h2 id={heading}>Replace your oldest run?</h2>
      <p>
        You have 50 unfinished runs. Continuing permanently deletes{" "}
        {session.title}, started {new Date(session.createdAt).toLocaleString()},
        and its {session.answeredCount} saved{" "}
        {session.answeredCount === 1 ? "choice" : "choices"}.
      </p>
      <div className="card-actions">
        <Link href="/history" className="button button-secondary">
          To History
        </Link>
        <button className="button button-primary" onClick={onContinue}>
          Continue
        </button>
      </div>
    </dialog>
  );
}
