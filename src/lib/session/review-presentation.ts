import type { PlaybackMode } from "@/lib/video/segment-controller";
import {
  isCurrentPlaybackEvent,
  type ScenarioPlaybackEvent,
  type ScenarioPlaybackStatus,
} from "@/lib/video/playback-events";

export type ReviewPresentationInput = {
  scopeKey: string;
  answerKey: string | null;
  mode: PlaybackMode;
  /** Only an intentional replay mount opts in; saved reviews stay quiet. */
  autoplayOnMount?: boolean;
  requireContinue?: boolean;
};

export type ReviewPresentationState = {
  scopeKey: string;
  answerKey: string | null;
  mode: PlaybackMode;
  generation: number;
  analysisVisible: boolean;
  requireContinue: boolean;
  resultsReady: boolean;
  status: ScenarioPlaybackStatus;
  autoplay: boolean;
};

export type ReviewPresentationAction =
  | { type: "SYNC"; input: ReviewPresentationInput }
  | { type: "PLAYBACK"; event: ScenarioPlaybackEvent }
  | { type: "SHOW_ANALYSIS"; playbackKey: string }
  | { type: "SKIP_TO_RESULTS"; playbackKey: string }
  | { type: "RESTART"; playbackKey: string };

export function createReviewPresentation(
  input: ReviewPresentationInput,
): ReviewPresentationState {
  return {
    scopeKey: input.scopeKey,
    answerKey: input.answerKey,
    mode: input.mode,
    generation: 0,
    analysisVisible: input.answerKey !== null,
    requireContinue: input.requireContinue ?? false,
    resultsReady:
      input.requireContinue === true &&
      input.answerKey !== null &&
      input.mode === "reveal",
    status: "idle",
    autoplay: input.mode !== "decision" && input.autoplayOnMount === true,
  };
}

export function synchronizeReviewPresentation(
  state: ReviewPresentationState,
  input: ReviewPresentationInput,
): ReviewPresentationState {
  if (state.scopeKey !== input.scopeKey)
    return {
      ...createReviewPresentation(input),
      generation: state.generation + 1,
    };
  if (state.answerKey !== input.answerKey) {
    const freshAnswer = state.answerKey === null && input.answerKey !== null;
    const next = createReviewPresentation(input);
    return {
      ...next,
      generation: state.generation + 1,
      resultsReady: !freshAnswer && next.resultsReady,
      analysisVisible: !freshAnswer && next.analysisVisible,
      autoplay: freshAnswer && input.mode !== "decision",
    };
  }
  if (state.mode !== input.mode)
    return {
      ...state,
      mode: input.mode,
      generation: state.generation + 1,
      status: "idle",
      autoplay: input.mode === "decision" ? false : state.autoplay,
    };
  return state;
}

export function getPlaybackKey(state: ReviewPresentationState): string {
  return JSON.stringify([
    state.scopeKey,
    state.answerKey,
    state.mode,
    state.generation,
  ]);
}

export function reviewPresentationReducer(
  state: ReviewPresentationState,
  action: ReviewPresentationAction,
): ReviewPresentationState {
  if (action.type === "SYNC")
    return synchronizeReviewPresentation(state, action.input);

  const playbackKey = getPlaybackKey(state);
  if (action.type === "PLAYBACK") {
    const { event } = action;
    if (!isCurrentPlaybackEvent(event, { playbackKey, mode: state.mode }))
      return state;
    // A decision frame is never playing, even if a provider sends a late event.
    if (state.mode === "decision") return state;
    const status = event.type === "started" ? "playing" : event.type;
    if (status === "complete" && state.mode === "reveal" && state.answerKey) {
      const resultsReady = state.resultsReady || state.requireContinue;
      const analysisVisible = state.analysisVisible || !state.requireContinue;
      if (
        status !== state.status ||
        resultsReady !== state.resultsReady ||
        analysisVisible !== state.analysisVisible
      )
        return { ...state, status, resultsReady, analysisVisible };
    }
    return status === state.status ? state : { ...state, status };
  }

  // An event handler retained by a preceding item cannot act on its successor.
  if (action.playbackKey !== playbackKey) return state;
  if (action.type === "SKIP_TO_RESULTS") {
    if (!state.requireContinue || !state.answerKey || state.mode !== "reveal")
      return state;
    return { ...state, resultsReady: true, autoplay: false };
  }
  if (action.type === "SHOW_ANALYSIS") {
    if (!state.answerKey || (state.requireContinue && !state.resultsReady))
      return state;
    if (state.analysisVisible && !state.autoplay) return state;
    return { ...state, analysisVisible: true, autoplay: false };
  }
  // Replay setup can select the next mode in the same batched event. The
  // adapter still freezes decision mode until that canonical mode changes.
  return {
    ...state,
    generation: state.generation + 1,
    status: "idle",
    resultsReady: false,
    autoplay: true,
  };
}
