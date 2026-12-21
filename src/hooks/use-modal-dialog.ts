"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";

export function useModalDialog(
  initialFocus: string,
  open = true,
  returnFocus?: Element | RefObject<HTMLElement | null> | null,
) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!open || !element) return;
    const opener =
      (returnFocus && "current" in returnFocus
        ? returnFocus.current
        : returnFocus) ?? document.activeElement;
    if (element.showModal) element.showModal();
    else element.setAttribute("open", "");
    element
      .querySelector<HTMLElement>(initialFocus)
      ?.focus({ preventScroll: true });
    return () => {
      element.close?.();
      if (opener instanceof HTMLElement && opener.isConnected)
        opener.focus({ preventScroll: true });
    };
  }, [initialFocus, open, returnFocus]);
  return dialog;
}
