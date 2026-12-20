"use client";

import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import styles from "./ConfirmationDialog.module.css";

const actions = ":is(input:not([type=hidden]), button):enabled, a[href]";

/** Put the safe action first so opening the dialog never focuses deletion. */
export function ConfirmationDialog({
  title,
  description,
  body,
  children,
  onDismiss,
  returnFocus,
}: {
  title: string;
  description: ReactNode;
  body?: ReactNode;
  children: ReactNode;
  onDismiss: () => void;
  returnFocus?: Element | null;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const details = useId();
  useLayoutEffect(() => {
    const element = dialog.current!;
    const opener = returnFocus ?? document.activeElement;
    if (element.showModal) element.showModal();
    else element.setAttribute("open", "");
    element.querySelector<HTMLElement>(actions)?.focus();
    return () => {
      element.close?.();
      if (opener instanceof HTMLElement && opener.isConnected)
        opener.focus({ preventScroll: true });
    };
  }, [returnFocus]);
  return (
    <dialog
      className={`product ${styles.dialog}`}
      ref={dialog}
      aria-modal="true"
      aria-labelledby={heading}
      aria-describedby={details}
      onCancel={(event) => {
        event.preventDefault();
        onDismiss();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onDismiss();
        }
        if (event.key !== "Tab") return;
        const controls =
          event.currentTarget.querySelectorAll<HTMLElement>(actions);
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (document.activeElement === (event.shiftKey ? first : last)) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }}
    >
      <h2 id={heading}>{title}</h2>
      <div id={details}>{description}</div>
      {body}
      <div className={styles.actions}>{children}</div>
    </dialog>
  );
}
