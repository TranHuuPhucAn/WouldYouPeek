"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AccountUser } from "@/contracts/auth";
import type {
  SessionSummary,
  SessionSnapshot,
  SessionTarget,
  StartSessionRequest,
} from "@/contracts/session";
import { getLibraryScenario } from "@/lib/client/library-api";
import { createOrResumeSession, getSession } from "@/lib/client/session-api";
import { ApiClientError } from "@/lib/client/api-response";
import { rememberVerificationScenario } from "@/lib/auth/verification-scenario";
import { invalidateAccountView } from "@/components/auth/AuthStateSync";
import { ReplacementDialog } from "./ReplacementDialog";
import { ActiveSessionEndControl } from "./ActiveSessionEndControl";
type SessionStartProps = {
  target: SessionTarget;
  expectedPublicationVersion?: string;
  viewer: AccountUser | null;
  returnTo: string;
  expectedContentVersion?: string;
  onFreshStart?: (session: SessionSnapshot) => void;
};
export function SessionStart(props: SessionStartProps) {
  // A refreshed preview or account change is a new start context. Never reuse
  // an uncertain command from a previously rendered publication or account.
  const context = JSON.stringify([
    props.viewer?.id,
    props.viewer?.emailVerified,
    props.target,
    props.expectedPublicationVersion,
    props.expectedContentVersion,
  ]);
  return <SessionStartState key={context} {...props} />;
}
function SessionStartState({
  target,
  expectedPublicationVersion,
  viewer,
  returnTo,
  expectedContentVersion,
  onFreshStart,
}: SessionStartProps) {
  const [oldest, setOldest] = useState<SessionSummary>();
  const playlist = target.kind === "playlist";
  const identity = JSON.stringify(target);
  const command = useRef<StartSessionRequest | null>(null);
  const checkVersion = useRef(true);
  const [changed, setChanged] = useState(false);
  const [activeSnapshot, setActiveSnapshot] = useState<SessionSnapshot | null>(
    null,
  );
  const [closed, setClosed] = useState(false);
  const startButton = useRef<HTMLButtonElement>(null);
  const restoreStartFocus = useRef(false);
  const router = useRouter(),
    requestId = useRef<string | null>(null),
    request = useRef<AbortController | null>(null),
    valid = useRef(true);
  const [pending, setPending] = useState(false),
    [error, setError] = useState<string | null>(null),
    [active, setActive] = useState<SessionSummary | null>(null),
    [unavailable, setUnavailable] = useState(false),
    [identityChanged, setIdentityChanged] = useState(false);
  useEffect(() => {
    if (!active && restoreStartFocus.current) {
      restoreStartFocus.current = false;
      startButton.current?.focus();
    }
  }, [active]);
  useEffect(() => {
    valid.current = true;
    const cancelRequest = () => {
      valid.current = false;
      request.current?.abort();
    };
    const invalidate = () => {
      cancelRequest();
      setActive(null);
      setActiveSnapshot(null);
      setOldest(undefined);
      setIdentityChanged(true);
    };
    window.addEventListener("wyp:identity-invalidated", invalidate);
    return () => {
      cancelRequest();
      window.removeEventListener("wyp:identity-invalidated", invalidate);
    };
  }, [identity, viewer?.id]);
  async function startScenario() {
    if (request.current || !valid.current || !viewer?.emailVerified) return;
    const controller = new AbortController();
    function interruptStart() {
      if (target.kind === "scenario")
        window.dispatchEvent(new Event("wyp:scenario-interrupted"));
    }
    if (target.kind === "scenario") {
      controller.signal.addEventListener("abort", interruptStart, {
        once: true,
      });
      window.dispatchEvent(new Event("wyp:scenario-start"));
    }
    request.current = controller;
    requestId.current ??= crypto.randomUUID();
    command.current ??=
      target.kind === "playlist"
        ? {
            requestId: requestId.current,
            target,
            expectedPublicationVersion: expectedPublicationVersion!,
          }
        : { requestId: requestId.current, target };
    setPending(true);
    setError(null);
    setActive(null);
    setActiveSnapshot(null);
    setClosed(false);
    try {
      // Recheck after capacity confirmation too. Once a command was sent,
      // an uncertain response must retry the same command even if withdrawn.
      if (
        target.kind === "scenario" &&
        expectedContentVersion &&
        checkVersion.current
      ) {
        const latest = await getLibraryScenario(
          target.scenarioId,
          controller.signal,
        );
        if (controller.signal.aborted || !valid.current) return;
        if (latest.contentVersion !== expectedContentVersion) {
          interruptStart();
          setChanged(true);
          setError(
            "This scenario has changed. Refresh the preview before starting.",
          );
          return;
        }
        checkVersion.current = false;
      }
      const response = await createOrResumeSession(
        command.current,
        controller.signal,
      );
      if (!controller.signal.aborted && valid.current) {
        if (
          onFreshStart &&
          response.created &&
          response.session.phase === "setup"
        )
          onFreshStart(response.session);
        else {
          router.push(`/play/${response.session.id}`);
          router.refresh();
        }
      }
    } catch (error) {
      if (controller.signal.aborted || !valid.current) return;
      interruptStart();
      if (
        error instanceof ApiClientError &&
        [401, 403].includes(error.status)
      ) {
        invalidateAccountView();
        return;
      }
      if (
        error instanceof ApiClientError &&
        error.code === "ACTIVE_SESSION_EXISTS"
      ) {
        checkVersion.current = true;
        setActive(
          error.details && "activeSession" in error.details
            ? error.details.activeSession
            : null,
        );
        setError(
          `Resume or end your current session before starting this ${target.kind}.`,
        );
        command.current = null;
        requestId.current = null;
      } else if (
        error instanceof ApiClientError &&
        error.code === "SESSION_LIMIT_REACHED"
      ) {
        checkVersion.current = true;
        if (error.details && "activeSession" in error.details)
          setOldest(error.details.activeSession);
        else setError(error.message);
      } else if (
        error instanceof ApiClientError &&
        ["SCENARIO_UNAVAILABLE", "PLAYLIST_UNAVAILABLE"].includes(error.code)
      ) {
        setUnavailable(true);
        setError(
          `This ${target.kind} is no longer available for new sessions. Your saved sessions remain available.`,
        );
      } else if (
        error instanceof ApiClientError &&
        error.code === "PLAYLIST_CHANGED"
      ) {
        setChanged(true);
        command.current = null;
        requestId.current = null;
        setError(
          "This playlist has changed. Refresh the preview before starting.",
        );
      } else
        setError(
          "We couldn’t confirm the start. Retry to recover the same session.",
        );
    } finally {
      if (request.current === controller) {
        request.current = null;
        setPending(false);
      }
    }
  }
  async function loadActiveSessionForEnd() {
    if (request.current || !valid.current || !viewer?.emailVerified || !active)
      return;
    const activeId = active.id;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError(null);
    try {
      const snapshot = await getSession(activeId, controller.signal);
      if (controller.signal.aborted || !valid.current) return;
      if (snapshot.status !== "in_progress") handleSessionEnded(activeId);
      else setActiveSnapshot(snapshot);
    } catch (error) {
      if (controller.signal.aborted || !valid.current) return;
      if (
        error instanceof ApiClientError &&
        [401, 403].includes(error.status)
      ) {
        invalidateAccountView();
        return;
      }
      setError(
        "Your current session couldn’t be checked. Retry before ending it.",
      );
    } finally {
      if (request.current === controller) {
        request.current = null;
        setPending(false);
      }
    }
  }
  function clearConflict() {
    restoreStartFocus.current = true;
    setActive(null);
    setActiveSnapshot(null);
    setError(null);
  }
  function handleSessionEnded(id: string) {
    if (!valid.current || active?.id !== id) return;
    clearConflict();
    setClosed(true);
  }
  const requiresFinish =
    !playlist &&
    !!active &&
    (activeSnapshot
      ? activeSnapshot.items.every((item) => item.answer !== null)
      : active.answeredCount === active.totalCount);
  const startControl = identityChanged ? (
    <p role="status">Your sign-in changed. Refreshing…</p>
  ) : !viewer?.emailVerified ? (
    <Link
      className={
        target.kind === "scenario" ? "primary-action" : "button button-primary"
      }
      href={`${viewer ? "/check-email" : "/sign-in"}?returnTo=${encodeURIComponent(returnTo)}`}
      onClick={() => {
        if (viewer && target.kind === "scenario")
          rememberVerificationScenario(viewer.id, target.scenarioId);
      }}
    >
      {playlist
        ? viewer
          ? "Verify email to play →"
          : "Sign in to play →"
        : viewer
          ? "Verify email to start"
          : "Sign in to start"}
    </Link>
  ) : (
    !active &&
    !unavailable &&
    !changed && (
      <button
        ref={startButton}
        className={
          target.kind === "scenario"
            ? "primary-action"
            : "button button-primary"
        }
        disabled={pending}
        onClick={() => void startScenario()}
      >
        {pending
          ? "Opening…"
          : error
            ? `Retry starting ${target.kind}`
            : {
                playlist: "Start playlist →",
                demo: "Start or resume demo",
                scenario: "Start Scenario",
              }[target.kind]}
      </button>
    )
  );
  return (
    <section
      className={playlist ? "scenario-start surface-card" : "scenario-start"}
    >
      {target.kind === "demo" ? (
        startControl
      ) : playlist ? (
        <>
          <h2>Your next session.</h2>
          <p>
            Play every scenario in the order shown. Your decisions and progress
            are saved.
          </p>
          {startControl}
        </>
      ) : (
        startControl
      )}
      {oldest && (
        <ReplacementDialog
          session={oldest}
          returnFocus={startButton.current}
          onDismiss={() => {
            command.current = null;
            requestId.current = null;
            setOldest(undefined);
          }}
          onContinue={(remember) => {
            if (!command.current) return;
            command.current = {
              ...command.current,
              replaceSessionId: oldest.id,
              rememberReplacement: remember || undefined,
            };
            setOldest(undefined);
            void startScenario();
          }}
        />
      )}
      {changed && (
        <a className="button button-secondary" href={returnTo}>
          Refresh {target.kind} preview
        </a>
      )}
      {closed && (
        <p role="status">
          Your previous session is closed. Saved decisions remain in History.
          Start this {target.kind} when you’re ready.
        </p>
      )}
      {error && (
        <p className="field-error" role="alert">
          {requiresFinish
            ? "Finish your current session before starting this scenario."
            : error}
        </p>
      )}
      {active && (
        <>
          <p>
            {active.title} · {active.answeredCount}/{active.totalCount}{" "}
            decisions saved.
          </p>
          {!activeSnapshot && (
            <Link
              className={
                target.kind === "scenario"
                  ? "primary-action"
                  : "button button-primary"
              }
              href={`/play/${active.id}`}
            >
              {requiresFinish
                ? "Finish current session"
                : "Resume current session →"}
            </Link>
          )}
          {activeSnapshot && viewer ? (
            <ActiveSessionEndControl
              key={activeSnapshot.id}
              snapshot={activeSnapshot}
              viewerId={viewer.id}
              onEnded={handleSessionEnded}
              onCancel={playlist ? undefined : clearConflict}
            />
          ) : (
            !requiresFinish && (
              <button
                className="button button-secondary"
                disabled={pending}
                onClick={() => void loadActiveSessionForEnd()}
              >
                {pending ? "Checking saved session…" : "End current session"}
              </button>
            )
          )}
          {!playlist && !activeSnapshot && (
            <button
              className="text-button"
              disabled={pending}
              onClick={clearConflict}
            >
              Cancel
            </button>
          )}
        </>
      )}
      {error && !active && !changed && (
        <Link href="/history" className="text-button">
          View saved sessions
        </Link>
      )}
      {(playlist || error) && (
        <Link href="/library" className="text-button">
          Back to library
        </Link>
      )}
    </section>
  );
}
