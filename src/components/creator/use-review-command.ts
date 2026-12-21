"use client";

import { useEffect, useRef, useState } from "react";
import { ApiClientError } from "@/lib/client/api-response";
import { invalidateAccountView } from "@/components/auth/AuthStateSync";

export function useReviewCommand<
  Command extends { kind: "review" | "publish" | "unpublish" },
>(viewerId: string, kind: "scenario" | "playlist", initialError?: string) {
  const [action, setAction] = useState<Command["kind"] | "reload" | null>(null),
    [error, setError] = useState<string | null>(initialError ?? null),
    [notice, setNotice] = useState<string | null>(null),
    [conflict, setConflict] = useState(!!initialError),
    [invalid, setInvalid] = useState(false),
    [retry, setRetry] = useState<Command | null>(null);

  const request = useRef<AbortController | null>(null),
    owner = useRef(viewerId);
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    feedback.current?.focus();
  }, [error, notice]);
  useEffect(() => {
    function invalidate() {
      request.current?.abort();
      setRetry(null);
      setInvalid(true);
    }
    if (owner.current !== viewerId) invalidate();
    window.addEventListener("wyp:identity-invalidated", invalidate);
    return () => {
      request.current?.abort();
      window.removeEventListener("wyp:identity-invalidated", invalidate);
    };
  }, [viewerId]);

  // An uncertain write can only be retried with its original request identity.
  async function run(
    next: Command | null,
    work: (signal: AbortSignal) => Promise<void>,
  ) {
    if (
      request.current ||
      invalid ||
      owner.current !== viewerId ||
      (retry && retry !== next)
    )
      return;
    const controller = new AbortController();
    request.current = controller;
    setAction(next?.kind ?? "reload");
    setError(null);
    setNotice(null);
    try {
      await work(controller.signal);
      if (!controller.signal.aborted) setRetry(null);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (
        error instanceof ApiClientError &&
        [401, 403].includes(error.status)
      ) {
        invalidateAccountView();
        return;
      }
      if (!next) {
        setError("The latest review couldn’t load. Try again.");
        return;
      }
      const rejected =
        error instanceof ApiClientError &&
        error.status >= 400 &&
        error.status < 500;
      const stale =
        error instanceof ApiClientError &&
        (error.status === 409 ||
          (kind === "playlist" && error.code === "DRAFT_NOT_READY"));
      setRetry(rejected ? null : next);
      setConflict(stale);
      setError(
        stale
          ? kind === "scenario"
            ? "This saved revision or review has changed. Reload and review the latest draft."
            : "The draft, credit or scenario availability changed. Reload and review the latest draft."
          : rejected
            ? error.message
            : "We couldn’t confirm this action. Retry the same action to safely recover its result.",
      );
    } finally {
      if (request.current === controller) {
        request.current = null;
        setAction(null);
      }
    }
  }
  return {
    action,
    pending: action !== null,
    invalid: invalid || owner.current !== viewerId,
    feedback,
    error,
    notice,
    setNotice,
    conflict,
    setConflict,
    retry,
    run,
  };
}
