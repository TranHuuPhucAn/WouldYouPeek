"use client";
import {
  useEffect,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AccountUser } from "@/contracts/auth";
import { ApiClientError } from "@/lib/client/api-response";
import { enableCreatorAccess } from "@/lib/client/account-api";
import { signOutAction } from "@/app/(auth)/actions";
import {
  invalidateAccountView,
  notifySignOut,
} from "@/components/auth/AuthStateSync";
import { LinkArrow } from "@/components/navigation/LinkArrow";
import styles from "./Account.module.css";

function RetrySection({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <div className={styles.row}>
      <p className={styles.error} role="alert">
        {children}
      </p>
      <button
        className="secondary-action"
        disabled={pending}
        aria-busy={pending}
        onClick={() => startTransition(() => router.refresh())}
      >
        Retry
      </button>
    </div>
  );
}

export function AccountPanel({
  viewer,
  profile,
  children,
  sample = false,
  passwordUpdated = false,
  operatorAccess = false,
  operatorAccessUnavailable = false,
}: {
  viewer: AccountUser;
  profile?: ReactNode;
  children?: ReactNode;
  sample?: boolean;
  passwordUpdated?: boolean;
  operatorAccess?: boolean;
  operatorAccessUnavailable?: boolean;
}) {
  const [enabled, setEnabled] = useState(false);
  const creator = viewer.role === "creator" || enabled;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  const router = useRouter();
  useEffect(() => () => request.current?.abort(), []);
  async function enable() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError(null);
    try {
      const next = await enableCreatorAccess(controller.signal);
      if (!controller.signal.aborted && next.id !== viewer.id) {
        invalidateAccountView(next.id);
        return;
      }
      if (!controller.signal.aborted && next.id === viewer.id) {
        setEnabled(true);
        router.refresh();
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      if (
        error instanceof ApiClientError &&
        [401, 403].includes(error.status)
      ) {
        invalidateAccountView();
        return;
      }
      setError("Creator access couldn’t be enabled. Please try again.");
    } finally {
      if (request.current === controller) {
        request.current = null;
        setPending(false);
      }
    }
  }
  return (
    <div className={styles.stack}>
      <section className={styles.panel} aria-labelledby="sign-in-details">
        <h2 id="sign-in-details">Sign-in details</h2>
        <div className={styles.row}>
          <div>
            <div className={styles.email}>
              <strong>{viewer.email}</strong>
              {viewer.emailVerified && !sample && (
                <span className={styles.success}>
                  <span aria-hidden="true">✓ </span>Verified
                </span>
              )}
            </div>
            <p>
              {sample
                ? "Preview creator · Changes are saved in this browser."
                : "Your email stays private."}
            </p>
          </div>
          {!sample && (
            <Link className="secondary-action" href="/reset-password">
              Change password
            </Link>
          )}
        </div>
        {passwordUpdated && (
          <p className={styles.success} role="status">
            Your password has been updated.
          </p>
        )}
      </section>
      <section className={styles.panel} aria-labelledby="creator-access">
        <div className={styles.row}>
          <h2 id="creator-access">
            {creator ? "Creator profile" : "Creator access"}
          </h2>
          {creator && (
            <Link href="/creator" className={styles.studio}>
              Open Creator Studio <LinkArrow diagonal />
            </Link>
          )}
        </div>
        {creator ? (
          <>
            {enabled && (
              <p role="status" className={styles.success}>
                Creator access enabled. Your saved practice is still in History.
              </p>
            )}
            {!sample &&
              viewer.role === "creator" &&
              (profile ?? (
                <RetrySection>
                  We couldn’t load your public creator name.
                </RetrySection>
              ))}
          </>
        ) : (
          <div className={styles.row}>
            <p>
              Build and publish scenarios and playlists on this account. You’ll
              keep your saved practice in History.
            </p>
            <button
              className="primary-action"
              onClick={enable}
              disabled={pending}
              aria-busy={pending}
            >
              {pending ? "Enabling…" : "Enable creator access"}
            </button>
          </div>
        )}
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
      </section>
      {(operatorAccess || operatorAccessUnavailable) &&
        viewer.emailVerified && (
          <section className={styles.panel} aria-labelledby="operator-access">
            <h2 id="operator-access">Operator access</h2>
            {operatorAccessUnavailable ? (
              <RetrySection>We couldn’t check operator access.</RetrySection>
            ) : (
              <div className={styles.row}>
                <p>
                  Review reported moments and manage their public visibility.
                </p>
                <Link href="/operator/reports" className="secondary-action">
                  Review scenario reports <LinkArrow diagonal />
                </Link>
              </div>
            )}
          </section>
        )}
      {children}
      {!sample && (
        <form
          className={styles.signOut}
          action={async () => {
            invalidateAccountView(null);
            try {
              await signOutAction();
            } finally {
              notifySignOut(viewer.id);
            }
          }}
        >
          <button className="secondary-action">Sign out</button>
        </form>
      )}
    </div>
  );
}
