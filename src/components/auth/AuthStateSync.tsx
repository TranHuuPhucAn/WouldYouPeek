"use client";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Recovery } from "@/components/Recovery";
import { safeReturnTo } from "@/lib/auth/return-to";
import { useRouter } from "next/navigation";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser";
import { getAccount } from "@/lib/client/account-api";
import { ApiClientError } from "@/lib/client/api-response";
const RECONCILING_IDENTITY = Symbol("reconciling identity");

export function invalidateAccountView(expectedViewerId?: string | null) {
  window.dispatchEvent(
    new CustomEvent("wyp:identity-invalidated", {
      detail: { expectedViewerId },
    }),
  );
}
// Server-action sign-out changes cookies without a browser Supabase event.
function signOutChannel(viewerId: string) {
  try {
    return new BroadcastChannel(`wyp:sign-out:${viewerId}`);
  } catch {
    // Tab visibility checks still run when the browser blocks messaging.
    return null;
  }
}

export function notifySignOut(viewerId: string) {
  const channel = signOutChannel(viewerId);
  channel?.postMessage("signed-out");
  channel?.close();
}

export function AuthStateSync({
  viewerId,
  authSnapshotKey,
  children,
}: {
  viewerId: string | null;
  authSnapshotKey?: string;
  children: React.ReactNode;
}) {
  const [invalid, setInvalid] = useState(false);
  const router = useRouter();
  const expectedViewer = useRef<
    string | null | undefined | typeof RECONCILING_IDENTITY
  >(undefined);
  useEffect(() => {
    if (
      expectedViewer.current === undefined ||
      expectedViewer.current === viewerId
    ) {
      setInvalid(false);
      expectedViewer.current = undefined;
    }
  }, [authSnapshotKey, viewerId]);
  useEffect(() => {
    let disposed = false;
    const controller = new AbortController();
    let authGeneration = 0;
    const invalidate = (event: Event) => {
      if (!disposed) {
        const next = (
          event as CustomEvent<{ expectedViewerId?: string | null }>
        ).detail?.expectedViewerId;
        if (next !== undefined) {
          expectedViewer.current = next;
          authGeneration++;
        }
        setInvalid(true);
        router.refresh();
      }
    };
    const recheckViewer = async (generation: number) => {
      try {
        const account = await getAccount(controller.signal);
        if (disposed || generation !== authGeneration) return;
        if (
          account.id !== viewerId ||
          expectedViewer.current === RECONCILING_IDENTITY
        )
          invalidateAccountView(account.id);
      } catch (error) {
        if (
          disposed ||
          generation !== authGeneration ||
          !(error instanceof ApiClientError)
        )
          return;
        if (error.status === 401) {
          if (viewerId) invalidateAccountView(null);
          else {
            // A browser-stored session may outlive its user or credentials.
            // The server has confirmed this is a guest; keep sign-in usable.
            expectedViewer.current = undefined;
            setInvalid(false);
          }
        } else if (
          error.status === 403 &&
          (viewerId || expectedViewer.current === RECONCILING_IDENTITY)
        ) {
          // An unverified account can still render the verification page.
          expectedViewer.current = undefined;
          invalidateAccountView();
        }
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible")
        void recheckViewer(++authGeneration);
    };
    window.addEventListener("wyp:identity-invalidated", invalidate);
    document.addEventListener("visibilitychange", onVisibilityChange);
    const signOut = viewerId && signOutChannel(viewerId);
    if (signOut) signOut.onmessage = () => invalidateAccountView(null);
    let unsubscribe: (() => void) | undefined;
    try {
      const { data } = createBrowserSupabaseClient().auth.onAuthStateChange(
        (event: AuthChangeEvent, session: Session | null) => {
          if (disposed) return;
          const generation = ++authGeneration;
          const id = session?.user.id ?? null;
          if (event === "SIGNED_OUT") {
            if (viewerId || expectedViewer.current !== undefined)
              invalidateAccountView(null);
          } else if (id !== viewerId) {
            // INITIAL_SESSION and SIGNED_IN can come from stale local storage.
            // Do not require the server to adopt that unverified browser ID.
            expectedViewer.current = RECONCILING_IDENTITY;
            if (viewerId) invalidateAccountView();
            void recheckViewer(generation);
          } else if (event === "TOKEN_REFRESHED")
            void recheckViewer(generation);
        },
      );
      unsubscribe = () => data.subscription.unsubscribe();
    } catch {
      /* The server renders service configuration failures on protected pages. */
    }
    return () => {
      disposed = true;
      controller.abort();
      if (signOut) signOut.close();
      unsubscribe?.();
      window.removeEventListener("wyp:identity-invalidated", invalidate);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [viewerId, router]);
  if (invalid)
    return (
      <Recovery
        title="Your sign-in has changed."
        description="We’re refreshing your account. Sign in again to return to your work."
      >
        <Link
          href={`/sign-in?returnTo=${encodeURIComponent(safeReturnTo(location.pathname))}`}
          className="primary-action"
        >
          Sign in
        </Link>
        <Link href="/library" className="secondary-action">
          Open Library
        </Link>
      </Recovery>
    );
  return children;
}
