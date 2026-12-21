"use client";
import {
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import type { SessionSnapshot, SessionSummary, ReplacementConfirmation } from "@/contracts/session";
import {
  advanceSession,
  answerSessionItem,
  createOrResumeSession,
  endSession,
  getSession,
} from "@/lib/client/session-api";
import { ApiClientError } from "@/lib/client/api-response";
import {
  createInitialSessionState,
  sessionReducer,
} from "@/lib/session/session-reducer";
import { invalidateAccountView } from "@/components/auth/AuthStateSync";
import {
  SessionCommands,
  type PendingCommand,
} from "@/lib/session/session-commands";

export function useChallengeSession(
  initialSession: SessionSnapshot,
  viewerId: string,
  recapOnSessionPage = false,
) {
  const router = useRouter();
  const [state, dispatch] = useReducer(
    sessionReducer,
    { snapshot: initialSession, viewerId },
    createInitialSessionState,
  );
  const request = useRef<AbortController | null>(null);
  const [session] = useState(() => new SessionCommands(initialSession));
  const [oldest, setOldest] = useState<SessionSummary>();
  const confirmed = useRef<ReplacementConfirmation | { replaceSessionId?: never }>({});
  const startId = useRef<string | null>(null);
  const startOpener = useRef<Element | null>(null);
  const valid = useRef(true);
  const current = useRef(state);
  current.current = state;
  // The server persists a locked choice. The unanswered decision is local to this tab.
  const checkpointKey =
    "wyp:decision:" + JSON.stringify([viewerId, state.snapshot.id]);
  const item = state.snapshot.items[state.currentIndex];
  const checkpoint = JSON.stringify([
    item?.id,
    state.challenge?.contentVersion,
    ...(state.snapshot.replayRevisions ? [state.snapshot.replayRevisions] : []),
  ]);
  const recorded =
    state.challenge?.setup.kind === "youtube" ||
    state.challenge?.setup.kind === "uploaded-video";
  useLayoutEffect(() => {
    if (!recorded || !item) return;
    try {
      if (state.phase === "review" || item.answer)
        sessionStorage.removeItem(checkpointKey);
      else if (
        state.phase === "setup" &&
        sessionStorage.getItem(checkpointKey) === checkpoint
      )
        dispatch({ type: "SETUP_FINISHED", challengeId: item.challenge.id });
    } catch {
      // Playback still works if the browser disallows session storage.
    }
  }, [recorded, item, state.phase, checkpointKey, checkpoint]);
  function rememberDecision(reached: boolean) {
    if (!recorded) return;
    try {
      if (reached) sessionStorage.setItem(checkpointKey, checkpoint);
      else sessionStorage.removeItem(checkpointKey);
    } catch {
      // Storage is optional for in-page playback.
    }
  }
  function invalidateIdentity() {
    valid.current = false;
    request.current?.abort();
    request.current = null;
    setOldest(undefined);
    session.clearPending();
    dispatch({ type: "AUTH_REQUIRED" });
  }
  useEffect(() => {
    valid.current = true;
    const invalidate = () => invalidateIdentity();
    window.addEventListener("wyp:identity-invalidated", invalidate);
    return () => {
      valid.current = false;
      request.current?.abort();
      window.removeEventListener("wyp:identity-invalidated", invalidate);
    };
  }, []);
  function adoptSnapshot(snapshot: SessionSnapshot, conflict = false) {
    const { reconfirmEnd, competingAnswerItemId } = session.accept(
      snapshot,
      conflict,
    );
    dispatch({
      type: "HYDRATE",
      snapshot,
      viewerId,
      competingAnswerItemId,
      preserveCommand: !!session.pending,
    });
    if (reconfirmEnd) {
      const saved = snapshot.items.filter((item) => item.answer).length;
      dispatch({
        type: "COMMAND_FAILED",
        unresolved: false,
        message: `Your session changed. ${saved} of ${snapshot.items.length} decisions saved. To end this session, confirm again.`,
      });
    }
  }
  useEffect(() => {
    if (viewerId !== current.current.viewerId) {
      invalidateIdentity();
      return;
    }
    if (valid.current && initialSession.revision > session.snapshot.revision) {
      try {
        const pending = session.pending;
        adoptSnapshot(initialSession);
        if (pending && !session.pending) {
          request.current?.abort();
          request.current = null;
        }
      } catch (error) {
        if (!(
          error instanceof ApiClientError && error.code === "INVALID_RESPONSE"
        ))
          throw error;
      }
    }
  }, [initialSession, viewerId]);
  function authFailure(error: unknown) {
    if (
      error instanceof ApiClientError &&
      (error.status === 401 || error.code === "EMAIL_NOT_VERIFIED")
    ) {
      invalidateIdentity();
      invalidateAccountView();
      router.refresh();
      return true;
    }
    return false;
  }
  function refreshAfterMutation(
    snapshot: SessionSnapshot,
    kind: PendingCommand["kind"],
  ) {
    // In-place playback still has the public preview URL. Refreshing it would
    // replace the next Setup with that preview instead of the saved snapshot.
    if (recapOnSessionPage) {
      if (snapshot.status === "in_progress") return;
      router.replace(`/play/${snapshot.id}`);
      router.refresh();
    } else if (kind === "advance" || snapshot.status === "ended") {
      router.refresh();
    }
  }
  async function execute(pending: PendingCommand) {
    if (request.current || !valid.current) return;
    session.start(pending);
    const controller = new AbortController();
    request.current = controller;
    dispatch({ type: "COMMAND_STARTED", kind: pending.kind });
    try {
      const response =
        pending.kind === "answer"
          ? await answerSessionItem(
              session.snapshot.id,
              pending.itemId,
              pending.input,
              controller.signal,
            )
          : pending.kind === "end"
            ? await endSession(
                session.snapshot.id,
                pending.input,
                controller.signal,
              )
            : await advanceSession(
                session.snapshot.id,
                pending.input,
                controller.signal,
              );
      if (!controller.signal.aborted && valid.current) {
        adoptSnapshot(response.session);
        refreshAfterMutation(response.session, pending.kind);
      }
    } catch (error) {
      if (controller.signal.aborted || !valid.current || authFailure(error))
        return;
      const conflict = error instanceof ApiClientError && error.status === 409;
      let rejected = error instanceof ApiClientError && error.status === 400;
      try {
        const snapshot = await getSession(
          session.snapshot.id,
          controller.signal,
        );
        if (controller.signal.aborted || !valid.current) return;
        adoptSnapshot(snapshot, conflict);
        if (!session.pending) {
          refreshAfterMutation(snapshot, pending.kind);
          return;
        }
      } catch (reconcileError) {
        if (
          reconcileError instanceof ApiClientError &&
          reconcileError.code === "INVALID_RESPONSE"
        )
          rejected = false;
        if (
          controller.signal.aborted ||
          !valid.current ||
          authFailure(reconcileError)
        )
          return;
      }
      if (rejected) session.clearPending();
      dispatch({
        type: "COMMAND_FAILED",
        message: rejected
          ? pending.kind === "end"
            ? "This session couldn’t be ended. Refresh and try again."
            : "That choice couldn’t be saved. Please check your selection and try again."
          : pending.kind === "end"
            ? "We couldn’t confirm the end. Retry to check the saved session."
            : "We couldn’t confirm the save. Retry to check and safely continue.",
        unresolved: !rejected,
      });
    } finally {
      if (request.current === controller) request.current = null;
    }
  }
  async function submitSelection() {
    if (session.pending) return execute(session.pending);
    if (state.phase !== "decision" || !state.selectedOptionId || !valid.current)
      return;
    return execute({
      kind: "answer",
      itemId: state.snapshot.items[state.currentIndex].id,
      input: {
        optionId: state.selectedOptionId,
        requestId: crypto.randomUUID(),
        expectedRevision: state.snapshot.revision,
      },
    });
  }
  async function advance() {
    if (session.pending) return execute(session.pending);
    if (state.phase !== "review" || !valid.current) return;
    return execute({
      kind: "advance",
      input: {
        fromItemId: state.snapshot.items[state.currentIndex].id,
        requestId: crypto.randomUUID(),
        expectedRevision: state.snapshot.revision,
      },
    });
  }
  async function endSessionEarly(expectedRevision: number) {
    const latest = current.current;
    if (
      request.current ||
      session.pending ||
      !valid.current ||
      latest.pending ||
      latest.unresolved ||
      latest.snapshot.status !== "in_progress" ||
      latest.snapshot.items.every((item) => item.answer)
    )
      return;
    if (expectedRevision !== latest.snapshot.revision) {
      dispatch({
        type: "COMMAND_FAILED",
        unresolved: false,
        message:
          "Your session changed. Review the saved count and confirm again.",
      });
      return;
    }
    return execute({
      kind: "end",
      input: { requestId: crypto.randomUUID(), expectedRevision },
    });
  }
  async function createNextSession() {
    if (
      request.current ||
      !["complete", "ended"].includes(state.phase) ||
      !valid.current
    )
      return;
    if (state.snapshot.target.kind === "playlist") {
      router.push(`/library/playlists/${state.snapshot.target.playlistId}`);
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    if (!oldest) startOpener.current = document.activeElement;
    startId.current ??= crypto.randomUUID();
    dispatch({ type: "COMMAND_STARTED" });
    try {
      const response = await createOrResumeSession(
        {
          requestId: startId.current,
          target: state.snapshot.target,
          ...confirmed.current,
        },
        controller.signal,
      );
      if (!controller.signal.aborted && valid.current) {
        router.push(`/play/${response.session.id}`);
        router.refresh();
      }
    } catch (error) {
      if (
        !controller.signal.aborted &&
        error instanceof ApiClientError &&
        error.code === "SESSION_LIMIT_REACHED" &&
        error.details &&
        "activeSession" in error.details
      )
        setOldest(error.details.activeSession);
      if (!controller.signal.aborted && !authFailure(error))
        dispatch({
          type: "COMMAND_FAILED",
          message:
            error instanceof ApiClientError &&
            error.code === "SESSION_LIMIT_REACHED"
              ? error.message
              : error instanceof ApiClientError &&
                  error.code === "SCENARIO_UNAVAILABLE"
                ? "This scenario is no longer available for new sessions. Your saved history is still here. Choose another in the library."
                : error instanceof ApiClientError &&
                    error.code === "ACTIVE_SESSION_EXISTS"
                  ? "Another session is active. Open Library to resume it before starting again."
                  : "Your new session couldn’t open. Please try again.",
          unresolved: false,
        });
    } finally {
      if (request.current === controller) request.current = null;
    }
  }
  return {
    state,
    submitSelection,
    advance,
    nextChallenge: advance,
    endSessionEarly,
    pendingKind: session.pending?.kind ?? null,
    retrySave: () => (session.pending ? execute(session.pending) : undefined),
    oldest,
    startOpener: startOpener.current,
    dismissReplacement: () => {
      startId.current = null;
      confirmed.current = {};
      setOldest(undefined);
    },
    confirmReplacement: (remember: boolean) => {
      if (!oldest) return;
      confirmed.current = { replaceSessionId: oldest.id, rememberReplacement: remember || undefined };
      setOldest(undefined);
      void createNextSession();
    },
    createNextSession,
    restart: createNextSession,
    invalidateIdentity,
    completeSetup: () => {
      rememberDecision(true);
      dispatch({ type: "SETUP_FINISHED", challengeId: state.challenge?.id });
    },
    selectOption: (optionId: string) =>
      dispatch({ type: "SELECT_OPTION", optionId }),
    replaySetup: () => {
      rememberDecision(false);
      dispatch({ type: "REPLAY_SETUP" });
    },
    showReviewSetup: () =>
      dispatch({ type: "SET_REVIEW_MEDIA", media: "setup" }),
    showReviewOutcome: () =>
      dispatch({ type: "SET_REVIEW_MEDIA", media: "outcome" }),
  };
}
