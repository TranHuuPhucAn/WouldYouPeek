"use client";
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import styles from "./PreviewPanel.module.css";

export const PreviewDismiss = createContext<(() => void) | null>(null);

export function PreviewPanel({
  label,
  fallback,
  children,
  actions,
  details,
}: {
  label: string;
  fallback: string;
  children: ReactNode;
  actions?: ReactNode;
  details?: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const back = useContext(PreviewDismiss);
  const dismiss = back ?? (() => router.replace(fallback));
  useLayoutEffect(() => {
    const element = dialog.current!;
    const opener = document.activeElement;
    if (element.showModal) element.showModal();
    else element.setAttribute("open", "");
    element.querySelector("button")?.focus({ preventScroll: true });
    return () => {
      element.close?.();
      if (opener instanceof HTMLElement && opener.isConnected)
        opener.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-label={label}
      aria-modal="true"
      className={`product ${styles.panel}`}
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        dismiss();
      }}
      onClick={(event) => {
        if (
          event.target === event.currentTarget &&
          event.clientX < event.currentTarget.getBoundingClientRect().left
        )
          dismiss();
      }}
      onKeyDown={(event) => {
        const panel = event.currentTarget;
        if ((event.target as HTMLElement).closest("dialog") !== panel) return;
        if (event.key === "Escape") {
          event.preventDefault();
          dismiss();
        }
        if (event.key !== "Tab") return;
        const controls = panel.querySelectorAll<HTMLElement>(
          "button:enabled, a[href], select:enabled, textarea:enabled, input:enabled",
        );
        const first = controls[0],
          last = controls[controls.length - 1];
        if (document.activeElement === (event.shiftKey ? first : last)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      }}
    >
      <button
        type="button"
        className={styles.close}
        aria-label="Close preview"
        onClick={dismiss}
      >
        ×
      </button>
      <div className={styles.body}>
        <div>{children}</div>
        {actions && <div className={styles.actions}>{actions}</div>}
        {details}
      </div>
    </dialog>
  );
}
