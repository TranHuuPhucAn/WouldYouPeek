"use client";
import { useEffect, useReducer, useRef } from "react";
import { useRouter } from "next/navigation";
import type {
  AdvanceSessionRequest,
  AnswerSessionRequest,
  EndSessionRequest,
  SessionSnapshot,
} from "@/contracts/session";
import {
  advanceSession,
  answerSessionItem,
  createOrResumeSession,
  endSession,
  getSession,
  validateSessionContinuity,
} from "@/lib/client/session-api";
import { ApiClientError } from "@/lib/client/api-response";
import {
  createInitialSessionState,
  sessionReducer,
} from "@/lib/session/session-reducer";
import { invalidateAccountView } from "@/components/auth/AuthStateSync";

type PendingCommand =
  | { kind: "answer"; itemId: string; input: AnswerSessionRequest }
  | { kind: "advance"; input: AdvanceSessionRequest }
  | { kind: "end"; input: EndSessionRequest };
export function useChallengeSession(
  initialSession: SessionSnapshot,
  viewerId: string,
) {
  const router = useRouter();
  const [state, dispatch] = useReducer(
    sessionReducer,
    { snapshot: initialSession, viewerId },
    createInitialSessionState,
  );
  const request = useRef<AbortController | null>(null);
  const command = useRef<PendingCommand | null>(null);
  const startId = useRef<string | null>(null);
  const valid = useRef(true);
  const current = useRef(state);
  current.current = state;
  function invalidateIdentity() {
    valid.current = false;
    request.current?.abort();
    request.current = null;
    command.current = null;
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
  const lastAcceptedSnapshot = useRef(initialSession);
  function adoptSnapshot(snapshot: SessionSnapshot) {
    validateSessionContinuity(snapshot, lastAcceptedSnapshot.current);
    lastAcceptedSnapshot.current = snapshot;
    command.current = null;
    dispatch({ type: "HYDRATE", snapshot, viewerId });
  }
  useEffect(() => {
    if (viewerId !== current.current.viewerId) {
      invalidateIdentity();
      return;
    }
    if (
      valid.current &&
      initialSession.revision > lastAcceptedSnapshot.current.revision
    ) {
      try {
        adoptSnapshot(initialSession);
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
  async function execute(pending: PendingCommand) {
    if (request.current || !valid.current) return;
    command.current = pending;
    const controller = new AbortController();
    request.current = controller;
    dispatch({ type: "COMMAND_STARTED", kind: pending.kind });
    try {
      const response =
        pending.kind === "answer"
          ? await answerSessionItem(
              lastAcceptedSnapshot.current.id,
              pending.itemId,
              pending.input,
              controller.signal,
            )
          : pending.kind === "end"
            ? await endSession(
                lastAcceptedSnapshot.current.id,
                pending.input,
                controller.signal,
              )
            : await advanceSession(
                lastAcceptedSnapshot.current.id,
                pending.input,
                controller.signal,
              );
      if (!controller.signal.aborted && valid.current) {
        adoptSnapshot(response.session);
        if (response.session.status === "ended") router.refresh();
      }
    } catch (error) {
      if (controller.signal.aborted || !valid.current || authFailure(error))
        return;
      const conflict = error instanceof ApiClientError && error.status === 409;
      let rejected = error instanceof ApiClientError && error.status === 400;
      try {
        const snapshot = await getSession(
          lastAcceptedSnapshot.current.id,
          controller.signal,
        );
        if (controller.signal.aborted || !valid.current) return;
        const item =
          pending.kind === "answer"
            ? snapshot.items.find((item) => item.id === pending.itemId)
            : pending.kind === "advance"
              ? snapshot.items.find(
                  (item) => item.id === pending.input.fromItemId,
                )
              : undefined;
        const resolved =
          snapshot.status !== "in_progress" ||
          (pending.kind === "answer"
            ? !!item?.answer
            : pending.kind === "advance" &&
              !!item &&
              snapshot.currentIndex! > item.position);
        if (resolved || conflict) {
          adoptSnapshot(snapshot);
          if (snapshot.status === "ended") router.refresh();
          if (pending.kind === "end" && !resolved) {
            dispatch({
              type: "COMMAND_FAILED",
              unresolved: false,
              message:
                "Your session changed. Review the saved count and confirm again.",
            });
          }
          return;
        }
        if (rejected)
          validateSessionContinuity(snapshot, lastAcceptedSnapshot.current);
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
      if (rejected) command.current = null;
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
    if (command.current) return execute(command.current);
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
    if (command.current) return execute(command.current);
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
      command.current ||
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
    startId.current ??= crypto.randomUUID();
    dispatch({ type: "COMMAND_STARTED" });
    try {
      const response = await createOrResumeSession(
        { requestId: startId.current, target: state.snapshot.target },
        controller.signal,
      );
      if (!controller.signal.aborted && valid.current)
        router.push(`/play/${response.session.id}`);
    } catch (error) {
      if (!controller.signal.aborted && !authFailure(error))
        dispatch({
          type: "COMMAND_FAILED",
          message:
            error instanceof ApiClientError &&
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
    pendingKind: command.current?.kind ?? null,
    retrySave: () => (command.current ? execute(command.current) : undefined),
    createNextSession,
    restart: createNextSession,
    invalidateIdentity,
    completeSetup: () =>
      dispatch({ type: "SETUP_FINISHED", challengeId: state.challenge?.id }),
    selectOption: (optionId: string) =>
      dispatch({ type: "SELECT_OPTION", optionId }),
    replaySetup: () => dispatch({ type: "REPLAY_SETUP" }),
    showReviewSetup: () =>
      dispatch({ type: "SET_REVIEW_MEDIA", media: "setup" }),
    showReviewOutcome: () =>
      dispatch({ type: "SET_REVIEW_MEDIA", media: "outcome" }),
  };
}
