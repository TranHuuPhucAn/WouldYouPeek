import Head from "next/head";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  instructions,
  order,
  stops,
  type CardInput,
  type Stop,
} from "@/components/tutorial/stops";
import { ScenarioHeader } from "@/components/challenge/ScenarioHeader";
import { ScenarioPlayback } from "@/components/challenge/ScenarioPlayback";
import { ScenarioStage } from "@/components/challenge/ScenarioStage";
import { ScenarioInformation } from "@/components/challenge/ScenarioInformation";
import {
  analysisLabel,
  ScenarioCardButton,
} from "@/components/library/ScenarioCard";
import { ScenarioPreviewFrame } from "@/components/challenge/ScenarioPreviewFrame";
import { DecisionPanel } from "@/components/challenge/DecisionPanel";
import { FeedbackPanel } from "@/components/challenge/FeedbackPanel";
import { ReviewControls } from "@/components/challenge/ReviewControls";
import { ResultsPanel } from "@/components/challenge/ResultsPanel";
import { isCurrentPlaybackEvent } from "@/lib/video/playback-events";
import type { AuthoredChallenge } from "@/server/challenges/data";
import fixtures from "../../supabase/fixtures/demo-scenarios.json";
import styles from "./tutorial.module.css";

export function getStaticProps() {
  const example = (fixtures as AuthoredChallenge[]).find(
    (item) => item.id === "bind-clove-utility-window",
  );
  if (!example) throw new Error("Tutorial scenario missing");
  // These fields are public in the static page, including before a decision.
  const {
    player,
    map,
    agent,
    round,
    side,
    score,
    videoId,
    url,
    title,
    uploader,
    matchType,
  } = example.source;
  const { kind, alt, atSeconds } = example.decision;
  const { optionId, description } = example.observedAction;
  const { author, notice, rationale, limitations } = example.analysis;
  const segment = ({
    kind,
    videoId,
    startSeconds,
    endSeconds,
    alt,
  }: AuthoredChallenge["setup"]) => ({
    kind,
    videoId,
    startSeconds,
    endSeconds,
    alt,
  });
  return {
    props: {
      indexable: process.env.WYP_RELEASE_ENVIRONMENT === "production",
      challenge: {
        title: example.title,
        topic: example.topic,
        context: example.context,
        question: example.question,
        mediaStatus: example.mediaStatus,
        knownFacts: example.knownFacts,
        unknowns: example.unknowns,
        source: {
          kind: example.source.kind,
          player,
          map,
          agent,
          round,
          side,
          score,
          videoId,
          url,
          title,
          uploader,
          matchType,
        },
        setup: segment(example.setup),
        decision: { kind, alt, atSeconds },
        reveal: segment(example.reveal),
        options: example.options.map(
          ({ id, label, assessment, explanation, acceptableWhen, risks }) => ({
            id,
            label,
            assessment,
            explanation,
            acceptableWhen,
            risks,
          }),
        ),
        observedAction: { optionId, description },
        analysis: { author, notice, rationale, limitations },
        takeaway: example.takeaway,
        outcomeText: example.outcomeText,
      },
    },
  };
}

type TutorialProps = ReturnType<typeof getStaticProps>["props"];
const credit = { editorialOrigin: "curated", provenance: "ai" } as const;

export default function Tutorial({ indexable, challenge }: TutorialProps) {
  const [complete, setComplete] = useState(false);
  const completionHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (complete) completionHeading.current?.focus();
  }, [complete]);

  return (
    <>
      <Head>
        <title>Tutorial · Would You Peek?</title>
        {!indexable && <meta name="robots" content="noindex,nofollow" />}
      </Head>
      {complete ? (
        <main className={styles.tutorial} lang="en">
          <Link className={styles.exit} href="/">
            Exit tutorial
          </Link>
          <div className={styles.completion}>
            <h1 ref={completionHeading} tabIndex={-1}>
              You're ready to play!
            </h1>
            <p>
              Every scenario is an opportunity to make your own call, challenge
              your thinking and learn from the outcome.
            </p>
            <Link className="button button-primary" href="/library">
              Explore scenarios
            </Link>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setComplete(false)}
            >
              Replay tutorial
            </button>
          </div>
        </main>
      ) : (
        <TutorialVisit
          challenge={challenge}
          onFinish={() => setComplete(true)}
        />
      )}
    </>
  );
}

type Clip =
  | { mode: "setup"; after: "replaySetup" | "choose" | "confirm" }
  | { mode: "reveal"; after: "results" };

function TutorialVisit({
  challenge,
  onFinish,
}: {
  challenge: TutorialProps["challenge"];
  onFinish: () => void;
}) {
  const [{ stop, unavailable }, setProgress] = useState<{
    stop: Stop | "playing";
    unavailable: boolean;
  }>({ stop: "card", unavailable: false });
  function setStop(stop: Stop) {
    setProgress((current) => ({ ...current, stop }));
  }
  const [selection, setSelection] = useState<string | null>(null);
  const [clip, setClip] = useState<Clip & { run: number }>({
    run: 0,
    mode: "setup",
    after: "replaySetup",
  });
  const step = stop === "playing" ? null : stops[stop];
  const decision = step?.view === "decision";
  const lesson = stop === "information";
  const [discovered, setDiscovered] = useState(false);
  const [cardInput, setCardInput] = useState<CardInput | null>(null);
  const deciding = stop === "choose" || stop === "confirm";
  const reviewing = step?.view === "review";
  const results = step?.view === "results" || reviewing;
  const dismissTo = step && "dismissTo" in step ? step.dismissTo : null;
  const answer =
    clip.mode === "reveal" && selection
      ? {
          selectedOptionId: selection,
          observedAction: challenge.observedAction,
          matchesPro: selection === challenge.observedAction.optionId,
          selectedAssessment:
            challenge.options.find(({ id }) => id === selection)?.assessment ??
            null,
          takeaway: challenge.takeaway,
          analysis: challenge.analysis,
          outcomeText: challenge.outcomeText,
          recommendedOptionIds: challenge.options
            .filter((option) => option.assessment === "recommended")
            .map((option) => option.id),
          optionFeedback: challenge.options.map(({ id, ...feedback }) => ({
            optionId: id,
            ...feedback,
          })),
          reveal: challenge.reveal,
        }
      : null;
  const mode = decision ? "decision" : clip.mode;
  const playbackKey = `${mode}-${clip.run}`;
  function playClip(next: Clip) {
    setClip(({ run }) => ({ run: run + 1, ...next }));
    // Keep a failure preparing the opening frame through dismissal of the playback instructions.
    setProgress((current) => ({
      stop: "playing",
      unavailable: next.after === "replaySetup" && current.unavailable,
    }));
  }
  const [touch, setTouch] = useState(false);
  const click = touch ? "Tap" : "Click";
  useEffect(() => {
    const query = window.matchMedia?.("(pointer: coarse)");
    if (!query) return;
    const update = () => setTouch(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);
  const action = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const exitLink = useRef<HTMLAnchorElement>(null);
  const instruction = useRef<HTMLDivElement>(null);
  const scenario = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const replay = useRef<HTMLButtonElement>(null);
  const input = cardInput ?? (touch ? "touch" : "mouse");
  useEffect(() => {
    if (lesson && discovered && input === "touch")
      instruction.current?.scrollIntoView?.({
        block: "start",
        behavior: "instant",
      });
  }, [lesson, discovered, input]);
  useEffect(() => {
    if (!lesson) return;
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Tab" || event.key === " " || event.key === "Enter")
        setCardInput("keyboard");
      if (event.key !== "Enter" || event.target === exitLink.current) return;
      if (event.repeat || discovered) event.preventDefault();
      if (!event.repeat && discovered) setStop("choose");
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [lesson, discovered]);
  useEffect(() => {
    function position() {
      const choice =
        deciding &&
        panel.current?.querySelector<HTMLInputElement>(
          stop === "confirm"
            ? "input[type=radio]:checked"
            : "input[type=radio]",
        );
      const target =
        stop === "debrief"
          ? heading.current
          : stop === "playing" && !unavailable
            ? stage.current
            : choice || action.current || stage.current;
      target?.focus({ preventScroll: true });

      const guide = instruction.current;
      const behavior = window.matchMedia?.("(prefers-reduced-motion: reduce)")
        .matches
        ? "instant"
        : "smooth";
      if (stop === "preview") {
        scenario.current?.scrollIntoView?.({ block: "start", behavior });
      } else if (stop === "playing") {
        if (document.fullscreenElement && !unavailable)
          stage.current?.scrollTo?.({ top: 0, behavior });
        else target?.scrollIntoView?.({ block: "center", behavior });
      } else if (guide && panel.current && (deciding || stop === "results")) {
        const bounds = guide.getBoundingClientRect();
        const beside =
          bounds.right <= panel.current.getBoundingClientRect().left;
        if (beside) {
          (stop === "confirm"
            ? action.current
            : stage.current
          )?.scrollIntoView?.({ block: "center", behavior });
        } else if (deciding && replay.current) {
          // Stack the decision below Replay. On very short screens keep Lock
          // reachable even if the full decision no longer fits at once.
          const lock = stop === "confirm" && action.current;
          // Reserve the scroll margins above Replay and below Lock.
          const available = window.innerHeight - 36 - 18;
          if (
            lock &&
            lock.getBoundingClientRect().bottom -
              replay.current.getBoundingClientRect().top >
              available
          ) {
            lock.scrollIntoView?.({ block: "end", behavior });
          } else {
            replay.current.scrollIntoView?.({ block: "start", behavior });
          }
        } else {
          guide.scrollIntoView?.({ block: "start", behavior });
        }
      } else {
        guide?.scrollIntoView?.({
          block: stop === "debrief" ? "start" : "center",
          behavior,
        });
      }
    }
    position();
    document.addEventListener("fullscreenchange", position);
    return () => document.removeEventListener("fullscreenchange", position);
  }, [stop, unavailable, deciding]);

  const exit = (
    <Link ref={exitLink} className={styles.exit} href="/">
      Exit tutorial
    </Link>
  );
  const guide = stop !== "playing" && (
    <div ref={instruction} className={styles.guide} aria-live="polite">
      <div id="instruction">
        <span className={styles.count}>
          {order.indexOf(stop) + 1} of {order.length}
        </span>
        {instructions(
          stop,
          click,
          answer?.matchesPro ?? false,
          input,
          discovered,
        )}
      </div>
      {dismissTo && (
        <button ref={action} type="button" aria-describedby="instruction">
          {touch ? "Tap" : "Left-click"} anywhere to continue
        </button>
      )}
    </div>
  );
  const information = (
    <ScenarioInformation
      key={lesson ? "lesson" : "free"}
      challenge={challenge}
      firstButtonRef={lesson ? action : undefined}
      describedBy={lesson ? "instruction" : undefined}
      onOpen={lesson && !discovered ? () => setDiscovered(true) : undefined}
    />
  );
  return (
    <main
      className={styles.tutorial}
      lang="en"
      onPointerDown={({ pointerType }) => {
        if (stop === "replaySetup" || lesson)
          setCardInput(pointerType === "mouse" && !touch ? "mouse" : "touch");
      }}
      onPointerMove={({ pointerType }) => {
        if (lesson && pointerType === "mouse" && !touch) setCardInput("mouse");
      }}
      onFocusCapture={({ target }) => {
        if (
          deciding &&
          (target === replay.current || panel.current?.contains(target))
        ) {
          target.scrollIntoView?.({ block: "nearest", behavior: "instant" });
        }
      }}
      onKeyDown={(event) => {
        if (stop === "replaySetup") setCardInput("keyboard");
        if (
          stop === "debrief" &&
          event.target === heading.current &&
          (event.key === "Enter" || event.key === " ")
        ) {
          event.preventDefault();
          setStop("alternatives");
        }
      }}
      onClickCapture={(event) => {
        if (
          !(event.target instanceof Element) ||
          exitLink.current?.contains(event.target)
        )
          return;
        if (lesson && discovered) {
          event.preventDefault();
          event.stopPropagation();
          setStop("choose");
          return;
        }
        if (event.target.closest("[data-information]")) return;
        if (dismissTo) {
          event.preventDefault();
          event.stopPropagation();
          if (dismissTo === "playing")
            playClip({ mode: "setup", after: "replaySetup" });
          else setStop(dismissTo);
          return;
        }
        if (stop === "playing" || action.current?.contains(event.target))
          return;
        if (deciding) {
          if (replay.current?.contains(event.target)) return;
          const radio = event.target.closest("label")?.control;
          if (
            radio instanceof HTMLInputElement &&
            radio.type === "radio" &&
            panel.current?.contains(radio)
          )
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        const still = window.matchMedia?.(
          "(prefers-reduced-motion: reduce)",
        ).matches;
        (action.current ?? panel.current)?.animate?.(
          {
            outline: "3px solid #fff4e8",
            outlineOffset: still ? "5px" : ["3px", "10px", "3px"],
          },
          { duration: 450, easing: "ease-in-out" },
        );
      }}
    >
      {(stop === "card" || stop === "preview" || stop === "replayScenario") &&
        exit}
      {stop === "card" ? (
        <div className={styles.opening}>
          {guide}
          <div className={styles.spotlight}>
            <ScenarioCardButton
              ref={action}
              describedBy="instruction"
              scenario={{
                ...challenge,
                player: { displayName: challenge.source.player },
                ...credit,
              }}
              onOpen={() => setStop("preview")}
            />
          </div>
          <p className={styles.warning}>
            Be careful! There won't be anything saved in the tutorial
          </p>
        </div>
      ) : (
        <div
          ref={scenario}
          className="scenario-player"
          data-preview={stop === "preview" || undefined}
          data-review={reviewing ? stop : undefined}
        >
          <ScenarioHeader
            challenge={challenge}
            phase={
              reviewing
                ? "analysis"
                : results
                  ? "results"
                  : mode === "reveal"
                    ? "continuation"
                    : mode
            }
            preview
          >
            {reviewing && (
              <div className={styles.replay}>
                {stop === "replayScenario" && guide}
                <button
                  className="button button-secondary"
                  type="button"
                  tabIndex={-1}
                >
                  Replay Scenario
                </button>
              </div>
            )}
          </ScenarioHeader>
          {stop === "preview" ? (
            <ScenarioPreviewFrame>
              <div className={styles.preview}>
                {guide}
                <button
                  className={`button button-primary ${styles.spotlight}`}
                  ref={action}
                  type="button"
                  aria-describedby="instruction"
                  onClick={() => setStop("controls")}
                >
                  Start Scenario
                </button>
              </div>
            </ScenarioPreviewFrame>
          ) : (
            <div
              className={styles.playback}
              data-stop={stop}
              data-deciding={deciding || undefined}
              data-guided-panel={
                lesson || deciding || (results && !reviewing) || undefined
              }
            >
              <ScenarioStage
                stageRef={stage}
                panelRef={panel}
                replayRef={replay}
                source={challenge.setup.kind}
                controlsInert={
                  stop === "controls" ||
                  stop === "replaySetup" ||
                  lesson ||
                  reviewing
                }
                panelInert={stop === "replaySetup"}
                fullscreenDisabled={decision || results}
                replayDisabled={results}
                results={
                  results &&
                  answer && (
                    <ResultsPanel
                      options={challenge.options}
                      answer={answer}
                      information={information}
                      analysisVisible={reviewing}
                      continueButton={
                        stop === "continue"
                          ? {
                              ref: action,
                              "aria-describedby": "instruction",
                            }
                          : { inert: !reviewing }
                      }
                      afterContinue={stop === "continue" && guide}
                      onContinue={() => setStop("debrief")}
                    />
                  )
                }
                decision={
                  decision && (
                    <DecisionPanel
                      information={
                        (lesson || deciding) && (
                          <>
                            {lesson && guide}
                            {information}
                          </>
                        )
                      }
                      question={challenge.question}
                      options={challenge.options}
                      selectedOptionId={selection}
                      submitButton={
                        stop === "confirm"
                          ? { ref: action, "aria-describedby": "instruction" }
                          : undefined
                      }
                      pending={false}
                      choicesInert={lesson}
                      error={null}
                      onSelect={(id) => {
                        if (!deciding) return;
                        setSelection(id);
                        setStop("confirm");
                      }}
                      onSubmit={
                        deciding
                          ? () => playClip({ mode: "reveal", after: "results" })
                          : undefined
                      }
                    />
                  )
                }
                onReplay={() => {
                  if (deciding) playClip({ mode: "setup", after: stop });
                }}
                overlayContent={
                  <>
                    {!reviewing && exit}
                    {!reviewing && !lesson && stop !== "continue" && guide}
                  </>
                }
              >
                <div className={styles.media} inert={stop !== "playing"}>
                  {unavailable ? (
                    <>
                      <div className="scenario-preview">
                        <p id="video-error">This video is unavailable.</p>
                      </div>
                      {stop === "playing" && (
                        <div className="video-message">
                          <button
                            type="button"
                            className="button button-primary"
                            aria-describedby="video-error"
                            ref={action}
                            onClick={() => setStop(clip.after)}
                          >
                            Skip the video
                          </button>
                        </div>
                      )}
                    </>
                  ) : (
                    <ScenarioPlayback
                      challenge={challenge}
                      answer={answer}
                      showingResults={results}
                      hidePlayButton={results}
                      mode={mode}
                      analysisVisible={reviewing}
                      suspended={reviewing}
                      playbackKey={playbackKey}
                      autoplay={stop === "playing"}
                      holdSetupStart={stop === "controls"}
                      onPlaybackEvent={(event) => {
                        if (
                          !isCurrentPlaybackEvent(event, { playbackKey, mode })
                        )
                          return;
                        if (event.type === "blocked" || event.type === "error")
                          setProgress((current) => ({
                            ...current,
                            unavailable: true,
                          }));
                        if (event.type === "complete")
                          setProgress((current) =>
                            current.stop === "playing" && !current.unavailable
                              ? { ...current, stop: clip.after }
                              : current,
                          );
                      }}
                      onReadAnalysis={() => {}}
                    />
                  )}
                </div>
              </ScenarioStage>
            </div>
          )}
          {stop === "preview" && (
            <section className="scenario-context" aria-label="The situation">
              <p className="scenario-situation">{challenge.context}</p>
              <p>{analysisLabel(credit)}</p>
            </section>
          )}
          {reviewing && answer && (
            <>
              {stop !== "replayScenario" && exit}
              {stop === "debrief" && guide}
              <FeedbackPanel
                challenge={challenge}
                answer={answer}
                headingRef={heading}
                headingId="analysis"
                headingDescription={
                  stop === "debrief" ? "instruction" : undefined
                }
                beforeDetails={stop === "alternatives" && guide}
                detailsTabIndex={-1}
                expandOptions
              />
              {stop === "reviewTools" && guide}
              <ReviewControls
                analysisVisible
                analysisId="analysis"
                reviewMedia="outcome"
                status="complete"
                mediaTabIndex={-1}
                onShowAnalysis={() => {}}
                onViewAnalysis={() => {}}
                onShowSetup={() => {}}
                onShowOutcome={() => {}}
                nextButton={
                  stop === "finish"
                    ? { ref: action, "aria-describedby": "instruction" }
                    : { tabIndex: -1 }
                }
                onNext={() => {
                  if (stop === "finish") onFinish();
                }}
                nextLabel="Finish session"
              />
              {stop === "finish" && guide}
            </>
          )}
        </div>
      )}
    </main>
  );
}
