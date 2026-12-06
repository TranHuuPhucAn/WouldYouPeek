import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useChallengeSession } from "@/hooks/use-challenge-session";
import * as api from "@/lib/client/session-api";
import { ApiClientError } from "@/lib/client/api-response";
import { reviewWithSavedPeek, snapshot, viewer } from "./session-fixtures";
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/components/auth/AuthStateSync", () => ({
  invalidateAccountView: () =>
    window.dispatchEvent(new Event("wyp:identity-invalidated")),
}));
vi.mock("@/lib/client/session-api", async (importOriginal) => ({
  ...(await importOriginal<typeof api>()),
  answerSessionItem: vi.fn(),
  advanceSession: vi.fn(),
  endSession: vi.fn(),
  getSession: vi.fn(),
  createOrResumeSession: vi.fn(),
}));
beforeEach(() => {
  vi.mocked(api.answerSessionItem)
    .mockReset()
    .mockResolvedValue({ session: snapshot("review"), replayed: false });
  vi.mocked(api.getSession).mockReset().mockResolvedValue(snapshot());
  vi.mocked(api.endSession)
    .mockReset()
    .mockResolvedValue({ session: snapshot("ended"), replayed: false });
  vi.mocked(api.advanceSession)
    .mockReset()
    .mockResolvedValue({ session: snapshot("setup", 1), replayed: false });
});
function ready() {
  const view = renderHook(() => useChallengeSession(snapshot(), viewer.id));
  act(() => view.result.current.completeSetup());
  act(() => view.result.current.selectOption("hold"));
  return view;
}
function startAdvance() {
  const { result, rerender } = renderHook(
    (session) => useChallengeSession(session, viewer.id),
    { initialProps: snapshot("review") },
  );
  let advance!: Promise<void>;
  act(() => {
    advance = result.current.advance();
  });
  return { result, rerender, advance };
}
async function saveNextAnswer({
  result,
  rerender,
}: ReturnType<typeof startAdvance>) {
  const next = snapshot("setup", 1);
  rerender(next);
  act(() => result.current.completeSetup());
  act(() => result.current.selectOption("hold"));
  const saved = snapshot("review", 1);
  vi.mocked(api.answerSessionItem).mockResolvedValueOnce({
    session: saved,
    replayed: false,
  });
  await act(() => result.current.submitSelection());
  expect(result.current.state.feedback).toEqual(saved.items[1].answer!.result);
}
describe("durable command coordination", () => {
  it("suppresses duplicate clicks and reveals only after save confirmation", async () => {
    let resolve!: (
      value: Awaited<ReturnType<typeof api.answerSessionItem>>,
    ) => void;
    vi.mocked(api.answerSessionItem).mockImplementation(
      () => new Promise((r) => (resolve = r)),
    );
    const { result } = ready();
    act(() => {
      void result.current.submitSelection();
      void result.current.submitSelection();
    });
    expect(api.answerSessionItem).toHaveBeenCalledTimes(1);
    expect(result.current.state.feedback).toBeNull();
    await act(async () =>
      resolve({ session: snapshot("review"), replayed: false }),
    );
    expect(result.current.state.phase).toBe("review");
  });
  it("keeps the competing saved answer and notice after the submission fails late", async () => {
    const response =
      Promise.withResolvers<
        Awaited<ReturnType<typeof api.answerSessionItem>>
      >();
    vi.mocked(api.answerSessionItem).mockReturnValueOnce(response.promise);
    const { result, rerender } = renderHook(
      (session) => useChallengeSession(session, viewer.id),
      { initialProps: snapshot() },
    );
    act(() => result.current.completeSetup());
    act(() => result.current.selectOption("hold"));
    let submission!: Promise<void>;
    act(() => {
      submission = result.current.submitSelection();
    });
    const saved = reviewWithSavedPeek();
    rerender(saved);
    expect(result.current.state).toMatchObject({
      phase: "review",
      selectedOptionId: "peek",
      feedback: saved.items[0].answer!.result,
      competingAnswerItemId: saved.items[0].id,
      pending: false,
      unresolved: false,
    });
    const review = result.current.state;
    await act(async () => {
      response.reject(new Error("Lost response"));
      await submission;
    });
    expect(result.current.state).toEqual(review);
    expect(result.current.pendingKind).toBeNull();
    await act(async () => result.current.retrySave());
    expect(api.answerSessionItem).toHaveBeenCalledTimes(1);
  });
  it("reconciles a lost response before exposing the continuation", async () => {
    vi.mocked(api.answerSessionItem).mockRejectedValueOnce(
      new Error("Lost response"),
    );
    vi.mocked(api.getSession).mockResolvedValueOnce(snapshot("review"));
    const { result } = ready();
    await act(() => result.current.submitSelection());
    expect(result.current.state.phase).toBe("review");
    expect(api.answerSessionItem).toHaveBeenCalledTimes(1);
  });
  it("retains exactly the same command on retry after an uncertain save", async () => {
    vi.mocked(api.answerSessionItem).mockRejectedValueOnce(
      new Error("Offline"),
    );
    vi.mocked(api.getSession).mockRejectedValueOnce(new Error("Offline"));
    const { result } = ready();
    await act(() => result.current.submitSelection());
    expect(result.current.state.unresolved).toBe(true);
    expect(result.current.state.feedback).toBeNull();
    act(() => result.current.selectOption("peek"));
    await act(() => result.current.retrySave());
    expect(vi.mocked(api.answerSessionItem).mock.calls[1].slice(0, 3)).toEqual(
      vi.mocked(api.answerSessionItem).mock.calls[0].slice(0, 3),
    );
    expect(result.current.state.phase).toBe("review");
  });
  it("keeps the next scenario playable when the confirmed advance later fails", async () => {
    const response =
      Promise.withResolvers<Awaited<ReturnType<typeof api.advanceSession>>>();
    vi.mocked(api.advanceSession).mockReturnValueOnce(response.promise);
    const { result, rerender, advance } = startAdvance();
    rerender(snapshot("setup", 1));
    await act(async () => {
      response.reject(new Error("Lost response"));
      await advance;
    });
    expect(result.current.state.currentIndex).toBe(1);
    expect(result.current.state.error).toBeNull();
    expect(result.current.state.unresolved).toBe(false);
    expect(result.current.pendingKind).toBeNull();
    await act(async () => result.current.retrySave());
    expect(api.advanceSession).toHaveBeenCalledTimes(1);
  });
  it("keeps the next answer pending when a confirmed advance fails during its save", async () => {
    const advanceResponse =
      Promise.withResolvers<Awaited<ReturnType<typeof api.advanceSession>>>();
    const answerResponse =
      Promise.withResolvers<
        Awaited<ReturnType<typeof api.answerSessionItem>>
      >();
    vi.mocked(api.advanceSession).mockReturnValueOnce(advanceResponse.promise);
    vi.mocked(api.answerSessionItem).mockReturnValueOnce(
      answerResponse.promise,
    );
    const { result, rerender, advance } = startAdvance();
    rerender(snapshot("setup", 1));
    act(() => result.current.completeSetup());
    act(() => result.current.selectOption("hold"));
    act(() => {
      void result.current.submitSelection();
    });
    expect(result.current.state.phase).toBe("submitting");

    await act(async () => {
      advanceResponse.reject(new Error("Lost response"));
      await advance;
    });
    expect(result.current.state.pending).toBe(true);
    expect(result.current.pendingKind).toBe("answer");
    expect(result.current.state.error).toBeNull();
    expect(result.current.state.feedback).toBeNull();

    const saved = snapshot("review", 1);
    await act(async () =>
      answerResponse.resolve({ session: saved, replayed: false }),
    );
    expect(result.current.state.feedback).toEqual(
      saved.items[1].answer!.result,
    );
    expect(result.current.state.pending).toBe(false);
    expect(result.current.pendingKind).toBeNull();
  });
  it("preserves the next answer's feedback when the advance response arrives late", async () => {
    const response =
      Promise.withResolvers<Awaited<ReturnType<typeof api.advanceSession>>>();
    vi.mocked(api.advanceSession).mockReturnValueOnce(response.promise);
    const play = startAdvance();
    await saveNextAnswer(play);
    const before = play.result.current.state;
    await act(async () => {
      response.resolve({ session: snapshot("setup", 1), replayed: false });
      await play.advance;
    });
    expect(play.result.current.state).toEqual(before);
  });
  it("preserves the next answer's feedback when the advance recovery fails late", async () => {
    const recovery = Promise.withResolvers<ReturnType<typeof snapshot>>();
    vi.mocked(api.advanceSession).mockRejectedValueOnce(
      new Error("Lost response"),
    );
    vi.mocked(api.getSession).mockReturnValueOnce(recovery.promise);
    const play = startAdvance();
    await waitFor(() => expect(api.getSession).toHaveBeenCalled());
    await saveNextAnswer(play);
    const before = play.result.current.state;
    await act(async () => {
      recovery.reject(new Error("Offline"));
      await play.advance;
    });
    expect(play.result.current.state).toEqual(before);
  });
  it("keeps an advance pending when a refresh changes a saved answer's identity and accepts later progress", async () => {
    const saved = snapshot("review");
    const next = snapshot("setup", 1);
    const later = snapshot("review", 1);
    const contradictory = structuredClone(later);
    contradictory.items[0].answer!.id = crypto.randomUUID();
    const response =
      Promise.withResolvers<Awaited<ReturnType<typeof api.advanceSession>>>();
    vi.mocked(api.advanceSession).mockReturnValueOnce(response.promise);
    const { result, rerender } = renderHook(
      (session) => useChallengeSession(session, viewer.id),
      { initialProps: saved },
    );
    act(() => {
      void result.current.advance();
    });
    const beforeRefresh = result.current.state;
    expect(beforeRefresh.pending).toBe(true);
    rerender(contradictory);
    expect(result.current.state).toEqual(beforeRefresh);
    expect(result.current.pendingKind).toBe("advance");

    await act(async () => response.resolve({ session: next, replayed: false }));
    expect(result.current.state.snapshot).toEqual(next);
    expect(result.current.state.pending).toBe(false);
    expect(result.current.pendingKind).toBeNull();
    rerender(later);
    expect(result.current.state.snapshot).toEqual(later);
  });
  it.each(["player", "reconciliation"])(
    "keeps the saved answer and retries the original command after a contradictory %s refresh",
    async (source) => {
      const saved = snapshot("review");
      const next = snapshot("setup", 1);
      const contradictory = structuredClone(next);
      contradictory.items[0].answer!.id = crypto.randomUUID();
      if (source === "player") {
        vi.mocked(api.advanceSession).mockRejectedValueOnce(
          new Error("Offline"),
        );
        vi.mocked(api.getSession).mockRejectedValueOnce(new Error("Offline"));
      } else {
        vi.mocked(api.advanceSession).mockRejectedValueOnce(
          new ApiClientError("INVALID_REQUEST", "Rejected", 400),
        );
        vi.mocked(api.getSession).mockResolvedValueOnce(contradictory);
      }
      const { result, rerender } = renderHook(
        (session) => useChallengeSession(session, viewer.id),
        { initialProps: saved },
      );
      await act(() => result.current.advance());
      if (source === "player") {
        const beforeRefresh = result.current.state;
        rerender(contradictory);
        expect(result.current.state).toEqual(beforeRefresh);
      }
      expect(result.current.state.unresolved).toBe(true);
      expect(result.current.state.snapshot).toEqual(saved);
      await act(() => result.current.retrySave());
      const calls = vi.mocked(api.advanceSession).mock.calls;
      expect(calls).toHaveLength(2);
      expect(calls[1].slice(0, 2)).toEqual(calls[0].slice(0, 2));
      expect(result.current.state.snapshot).toEqual(next);
    },
  );
  it("uses canonical state after a stale revision from another tab", async () => {
    vi.mocked(api.answerSessionItem).mockRejectedValueOnce(
      new ApiClientError("SESSION_CONFLICT", "Changed", 409),
    );
    vi.mocked(api.getSession).mockResolvedValueOnce(snapshot("setup", 1));
    const { result } = ready();
    await act(() => result.current.submitSelection());
    expect(result.current.state.currentIndex).toBe(1);
    expect(result.current.state.phase).toBe("setup");
  });
  it("keeps final feedback visible while Finish is failing and retries same ID", async () => {
    vi.mocked(api.advanceSession)
      .mockRejectedValueOnce(new Error("Offline"))
      .mockResolvedValueOnce({
        session: snapshot("completed"),
        replayed: true,
      });
    vi.mocked(api.getSession).mockRejectedValueOnce(new Error("Offline"));
    const { result } = renderHook(() =>
      useChallengeSession(snapshot("review", 2), viewer.id),
    );
    await act(() => result.current.advance());
    expect(result.current.state.phase).toBe("review");
    expect(result.current.state.feedback).toBeTruthy();
    await act(() => result.current.advance());
    expect(result.current.state.phase).toBe("complete");
    expect(vi.mocked(api.advanceSession).mock.calls[1][1]).toEqual(
      vi.mocked(api.advanceSession).mock.calls[0][1],
    );
  });
  it("aborts on unmount and never displays a late result", async () => {
    let resolve!: (
      value: Awaited<ReturnType<typeof api.answerSessionItem>>,
    ) => void;
    vi.mocked(api.answerSessionItem).mockImplementation(
      () => new Promise((r) => (resolve = r)),
    );
    const { result, unmount } = ready();
    act(() => {
      void result.current.submitSelection();
    });
    const signal = vi.mocked(api.answerSessionItem).mock.calls[0][3];
    unmount();
    expect(signal?.aborted).toBe(true);
    await act(async () =>
      resolve({ session: snapshot("review"), replayed: false }),
    );
  });
  it("invalidates and aborts on account switch", async () => {
    vi.mocked(api.answerSessionItem).mockImplementation(
      () => new Promise(() => {}),
    );
    const { result } = ready();
    act(() => {
      void result.current.submitSelection();
    });
    act(() => window.dispatchEvent(new Event("wyp:identity-invalidated")));
    expect(result.current.state.phase).toBe("auth-required");
    expect(vi.mocked(api.answerSessionItem).mock.calls[0][3]?.aborted).toBe(
      true,
    );
  });
  it("requires sign-in again on server auth expiry", async () => {
    vi.mocked(api.answerSessionItem).mockRejectedValueOnce(
      new ApiClientError("AUTH_REQUIRED", "Sign in", 401),
    );
    const { result } = ready();
    await act(() => result.current.submitSelection());
    expect(result.current.state.phase).toBe("auth-required");
    expect(result.current.state.feedback).toBeNull();
  });
  it("read-only replay makes no requests", () => {
    const { result } = renderHook(() =>
      useChallengeSession(snapshot("review"), viewer.id),
    );
    act(() => result.current.showReviewSetup());
    act(() => result.current.showReviewOutcome());
    expect(api.advanceSession).not.toHaveBeenCalled();
    expect(api.answerSessionItem).not.toHaveBeenCalled();
  });
  it("Play again creates a separate session and keeps retry ID", async () => {
    vi.mocked(api.createOrResumeSession)
      .mockRejectedValueOnce(new Error("Lost"))
      .mockResolvedValueOnce({
        session: { ...snapshot(), id: "55555555-5555-4555-8555-555555555555" },
        created: true,
        replayed: true,
      });
    const { result } = renderHook(() =>
      useChallengeSession(snapshot("completed"), viewer.id),
    );
    await act(() => result.current.createNextSession());
    await act(() => result.current.createNextSession());
    expect(vi.mocked(api.createOrResumeSession).mock.calls[1][0]).toEqual(
      vi.mocked(api.createOrResumeSession).mock.calls[0][0],
    );
    expect(router.push).toHaveBeenCalledWith(
      "/play/55555555-5555-4555-8555-555555555555",
    );
  });
});

describe("selected scenario replay", () => {
  it("starts the original scenario target again and retains its UUID on a lost response", async () => {
    const { selectedSnapshot } = await import("./creator-fixtures");
    const selected = selectedSnapshot("completed");
    vi.mocked(api.createOrResumeSession)
      .mockReset()
      .mockRejectedValueOnce(new Error("Lost response"))
      .mockResolvedValueOnce({
        session: selectedSnapshot(),
        created: true,
        replayed: false,
      });
    const { result } = renderHook(() =>
      useChallengeSession(selected, viewer.id),
    );
    await act(() => result.current.createNextSession());
    await act(() => result.current.createNextSession());
    const calls = vi.mocked(api.createOrResumeSession).mock.calls;
    expect(calls[0][0].target).toEqual(selected.target);
    expect(calls[1][0]).toEqual(calls[0][0]);
  });
  it("retains the saved recap when a scenario has been withdrawn", async () => {
    const { selectedSnapshot } = await import("./creator-fixtures");
    vi.mocked(api.createOrResumeSession)
      .mockReset()
      .mockRejectedValueOnce(
        new ApiClientError("SCENARIO_UNAVAILABLE", "Unavailable", 404),
      );
    const { result } = renderHook(() =>
      useChallengeSession(selectedSnapshot("completed"), viewer.id),
    );
    await act(() => result.current.createNextSession());
    expect(result.current.state.phase).toBe("complete");
    expect(result.current.state.completed).toHaveLength(1);
    expect(result.current.state.error).toMatch(/no longer available/);
  });
});

describe("ending durable sessions", () => {
  it.each(["before", "after"] as const)(
    "ignores the original End failure %s fresh confirmation at the refreshed saved count",
    async (timing) => {
      let failOriginal!: (reason: Error) => void;
      let finish!: () => void;
      vi.mocked(api.endSession)
        .mockImplementationOnce(
          () =>
            new Promise((_, reject) => {
              failOriginal = reject;
            }),
        )
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              finish = () =>
                resolve({ session: snapshot("ended", 1), replayed: false });
            }),
        );
      const { result, rerender } = renderHook(
        (session) => useChallengeSession(session, viewer.id),
        { initialProps: snapshot() },
      );
      let original!: Promise<void>;
      act(() => {
        original = result.current.endSessionEarly(0);
      });
      rerender(snapshot("review"));
      expect(result.current.state.completed).toHaveLength(1);
      const notice = result.current.state.error;
      expect(notice).toMatch(/1 of 3 decisions saved.*confirm again/);
      async function rejectOriginal() {
        await act(async () => {
          failOriginal(new Error("late failure"));
          await original;
        });
      }
      if (timing === "before") {
        await rejectOriginal();
        expect(result.current.state.error).toBe(notice);
      }
      await act(() => result.current.retrySave());
      await act(() => result.current.endSessionEarly(0));
      expect(api.endSession).toHaveBeenCalledTimes(1);

      let fresh!: Promise<void>;
      act(() => {
        fresh = result.current.endSessionEarly(1);
      });
      expect(vi.mocked(api.endSession).mock.calls[1][1].expectedRevision).toBe(
        1,
      );
      if (timing === "after") await rejectOriginal();
      expect(result.current.state.pending).toBe(true);
      expect(result.current.state.error).toBeNull();
      expect(result.current.pendingKind).toBe("end");
      await act(async () => {
        finish();
        await fresh;
      });
      expect(result.current.state.phase).toBe("ended");
    },
  );
  it("recovers a lost end response without repeating or fabricating the end", async () => {
    vi.mocked(api.endSession).mockRejectedValueOnce(new Error("lost"));
    vi.mocked(api.getSession).mockResolvedValueOnce(snapshot("ended"));
    const { result } = ready();
    await act(() => result.current.endSessionEarly(0));
    expect(result.current.state.phase).toBe("ended");
    expect(result.current.state.challenge).toBeNull();
    expect(api.endSession).toHaveBeenCalledTimes(1);
  });
  it("retains the exact end UUID after uncertain failure and blocks answers", async () => {
    vi.mocked(api.endSession).mockRejectedValueOnce(new Error("offline"));
    vi.mocked(api.getSession).mockRejectedValueOnce(new Error("offline"));
    const { result } = ready();
    await act(() => result.current.endSessionEarly(0));
    expect(result.current.state.unresolved).toBe(true);
    expect(result.current.pendingKind).toBe("end");
    await act(() => result.current.retrySave());
    expect(vi.mocked(api.endSession).mock.calls[0].slice(0, 2)).toEqual(
      vi.mocked(api.endSession).mock.calls[1].slice(0, 2),
    );
    expect(result.current.state.phase).toBe("ended");
    expect(api.answerSessionItem).not.toHaveBeenCalled();
  });
  it("requires a fresh confirmation after another tab answers first", async () => {
    vi.mocked(api.endSession).mockRejectedValueOnce(
      new ApiClientError("SESSION_CONFLICT", "changed", 409),
    );
    vi.mocked(api.getSession).mockResolvedValueOnce(snapshot("review"));
    const { result } = ready();
    await act(() => result.current.endSessionEarly(0));
    expect(result.current.state.snapshot.revision).toBe(1);
    expect(result.current.state.error).toMatch(/confirm again/);
    await act(() => result.current.retrySave());
    await act(() => result.current.endSessionEarly(0));
    expect(api.endSession).toHaveBeenCalledTimes(1);
    vi.mocked(api.endSession).mockResolvedValueOnce({
      session: { ...snapshot("ended", 1), revision: 2 },
      replayed: false,
    });
    await act(() => result.current.endSessionEarly(1));
    expect(api.endSession).toHaveBeenCalledTimes(2);
    expect(result.current.state.phase).toBe("ended");
  });
  it("does not end a fully answered run or race an answer save", async () => {
    const full = renderHook(() =>
      useChallengeSession(snapshot("review", 2), viewer.id),
    );
    await act(() => full.result.current.endSessionEarly(5));
    expect(api.endSession).not.toHaveBeenCalled();
    full.unmount();
    vi.mocked(api.answerSessionItem).mockImplementation(
      () => new Promise(() => {}),
    );
    const { result } = ready();
    act(() => {
      void result.current.submitSelection();
      void result.current.endSessionEarly(0);
    });
    expect(api.endSession).not.toHaveBeenCalled();
  });
  it("settles an uncertain answer when the canonical session was externally ended", async () => {
    vi.mocked(api.answerSessionItem).mockRejectedValueOnce(new Error("lost"));
    vi.mocked(api.getSession).mockResolvedValueOnce(snapshot("ended"));
    const { result } = ready();
    await act(() => result.current.submitSelection());
    expect(result.current.state.phase).toBe("ended");
    expect(result.current.state.unresolved).toBe(false);
    expect(result.current.state.completed).toHaveLength(0);
  });
});
