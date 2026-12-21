import { useEffect, useRef } from "react";

type Save = (allowed: boolean) => void;

declare global {
  interface Window {
    reviewCreation?: (action: string) => string;
  }
}

// Scoped to the mounted creator and document. Never intercept Storage itself.
export function useCreationReview(key: string) {
  const intercept = useRef<((save: Save) => () => void) | undefined>(undefined);
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_REVIEW_CREATION !== "1") return;
    let status = "idle";
    let pending: Save | undefined;
    let timeout: number;
    function finish(result: string) {
      clearTimeout(timeout);
      const save = pending;
      pending = undefined;
      status = result;
      intercept.current = undefined;
      save?.(result === "released");
    }
    window.reviewCreation = (action) => {
      if (action === "reset") finish("cancelled");
      if (action === "release") {
        if (!pending) throw Error("No pending save.");
        finish("released");
      }
      if (action === "hold" || action === "deny") {
        if (intercept.current) throw Error("Resolve the current rule first.");
        status = "armed " + action;
        timeout = window.setTimeout(() => finish("expired"), 120000);
        intercept.current = (save) => {
          pending = save;
          status = "pending";
          if (action === "deny") finish("denied");
          return () => {
            if (pending === save) {
              pending = undefined;
              finish("superseded");
            }
          };
        };
      }
      return status;
    };
    const cancel = () => finish("cancelled");
    window.addEventListener("pagehide", cancel);
    return () => {
      pending = undefined;
      cancel();
      window.removeEventListener("pagehide", cancel);
      delete window.reviewCreation;
    };
  }, [key]);
  return intercept;
}
