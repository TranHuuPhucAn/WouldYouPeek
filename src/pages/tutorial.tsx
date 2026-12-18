import Head from "next/head";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ScenarioHeader } from "@/components/challenge/ScenarioHeader";
import { ScenarioPlayback } from "@/components/challenge/ScenarioPlayback";
import { ScenarioStage } from "@/components/challenge/ScenarioStage";
import { ScenarioCardButton } from "@/components/library/ScenarioCard";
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
  const { review, ...challenge } = example;
  return {
    props: {
      indexable: process.env.WYP_RELEASE_ENVIRONMENT === "production",
      challenge,
    },
  };
}

type TutorialProps = ReturnType<typeof getStaticProps>["props"];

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

function TutorialVisit({
  challenge,
  onFinish,
}: {
  challenge: TutorialProps["challenge"];
  onFinish: () => void;
}) {
  const [{ stop, unavailable }, setProgress] = useState<{
    stop: number | null;
    unavailable: boolean;
  }>({ stop: 1, unavailable: false });
  function setStop(stop: number) {
    setProgress((current) => ({ ...current, stop }));
  }
  const [selection, setSelection] = useState<string | null>(null);
  const [clip, setClip] = useState({ run: 0, after: 4 });
  const decision = stop === 4 || stop === 5 || stop === 6;
  const results = stop === 7 || stop === 8;
  const reviewing = stop !== null && stop >= 9;
  const explanation =
    stop === 3 || stop === 4 || stop === 7 || (reviewing && stop !== 13);
  const answer =
    clip.after === 7 && selection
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
  const mode = decision ? "decision" : clip.after === 7 ? "reveal" : "setup";
  const playbackKey = `${mode}-${clip.run}`;
  function playClip(after: 4 | 5 | 6 | 7) {
    setClip(({ run }) => ({ run: run + 1, after }));
    // Keep a failure preparing the opening frame through dismissal of stop 3.
    setProgress((current) => ({
      stop: null,
      unavailable: after === 4 && current.unavailable,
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
  useEffect(() => {
    function position() {
      const deciding = stop === 5 || stop === 6;
      const choice =
        deciding &&
        stage.current?.querySelector<HTMLInputElement>(
          stop === 6 ? "input[type=radio]:checked" : "input[type=radio]",
        );
      const target =
        stop === 9
          ? heading.current
          : choice || action.current || stage.current;
      target?.focus({ preventScroll: true });
      const panel = stage.current?.querySelector(".scenario-panel");
      const besidePanel =
        (deciding || results) &&
        panel &&
        getComputedStyle(panel).gridRowStart === "picture";
      const anchor =
        (stop === 8 && besidePanel) || (stop === null && unavailable)
          ? target
          : stop === null || besidePanel
            ? stage.current?.querySelector(".scenario-screen")
            : (instruction.current ?? target);
      anchor?.scrollIntoView?.({
        block:
          stop === 9 || ((deciding || stop === 7) && !besidePanel)
            ? "start"
            : "center",
        behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)")
          .matches
          ? "instant"
          : "smooth",
      });
    }
    position();
    document.addEventListener("fullscreenchange", position);
    return () => document.removeEventListener("fullscreenchange", position);
  }, [stop, unavailable]);

  const exit = (
    <Link ref={exitLink} className={styles.exit} href="/">
      Exit tutorial
    </Link>
  );
  const reviewGuide = reviewing && (
    <div ref={instruction} className={styles.guide} aria-live="polite">
      <div id="instruction">
        <span className={styles.count}>{stop} of 13</span>
        {stop === 9 ? (
          <>
            <h1>Here's what you can learn</h1>
            <p>
              The Debrief explains why your decision makes sense and what you
              should consider next time.
            </p>
          </>
        ) : stop === 10 ? (
          <>
            <h1>There's more than one way to play</h1>
            <p>
              Explore when each decision works, what could go wrong and how the
              alternatives compare.
            </p>
          </>
        ) : stop === 11 ? (
          <>
            <h1>Want another look?</h1>
            <p>
              Use these tools to revisit the footage and return to your analysis
              at any time.
            </p>
          </>
        ) : stop === 12 ? (
          <>
            <h1>Want to try a different decision?</h1>
            <p>Replay Scenario lets you start over and try another approach.</p>
          </>
        ) : (
          <>
            <h1>You've completed your first scenario!</h1>
            <p>
              {click} <strong>Finish session</strong> to wrap things up.
            </p>
          </>
        )}
      </div>
      {explanation && (
        <button ref={action} type="button" aria-describedby="instruction">
          {touch ? "Tap" : "Left-click"} anywhere to continue
        </button>
      )}
    </div>
  );
  return (
    <main
      className={styles.tutorial}
      lang="en"
      onKeyDown={(event) => {
        if (
          stop === 9 &&
          event.target === heading.current &&
          (event.key === "Enter" || event.key === " ")
        ) {
          event.preventDefault();
          setStop(10);
        }
      }}
      onClickCapture={(event) => {
        if (
          !(event.target instanceof Element) ||
          exitLink.current?.contains(event.target)
        )
          return;
        if (explanation) {
          event.preventDefault();
          event.stopPropagation();
          if (stop === 3) playClip(4);
          else if (stop !== null) setStop(stop + 1);
          return;
        }
        if (stop === null || action.current?.contains(event.target)) return;
        if (
          (stop === 5 || stop === 6) &&
          event.target.closest(
            ".option-card, .decision-footer button:enabled, .scenario-player-actions button:enabled",
          )
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        const still = window.matchMedia?.(
          "(prefers-reduced-motion: reduce)",
        ).matches;
        (
          action.current ?? stage.current?.querySelector(".scenario-panel")
        )?.animate?.(
          {
            outline: "3px solid #fff4e8",
            outlineOffset: still ? "5px" : ["3px", "10px", "3px"],
          },
          { duration: 450, easing: "ease-in-out" },
        );
      }}
    >
      {(stop === 1 || stop === 2 || reviewing) && exit}
      {stop === 1 ? (
        <div className={styles.opening}>
          <div className={styles.guide} id="instruction" aria-live="polite">
            <span className={styles.count}>1 of 13</span>
            <h1>Let's start your first scenario</h1>
            <p>{click} on the card to get started!</p>
          </div>
          <div className={styles.spotlight}>
            <ScenarioCardButton
              ref={action}
              describedBy="instruction"
              scenario={{
                ...challenge,
                player: { displayName: challenge.source.player },
                editorialOrigin: "curated",
                provenance: "ai",
              }}
              onOpen={() => setStop(2)}
            />
          </div>
          <p className={styles.warning}>
            Be careful! There won't be anything saved in the tutorial
          </p>
        </div>
      ) : (
        <div
          className="scenario-player"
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
                {stop === 12 && reviewGuide}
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
          {stop === 2 ? (
            <div className={styles.preview}>
              <div className={styles.guide} id="instruction" aria-live="polite">
                <span className={styles.count}>2 of 13</span>
                <h1>Ready to play?</h1>
                <p>
                  You'll be watching a real match from a professional player's
                  perspective.
                </p>
                <p>
                  {click} <strong>Start Scenario</strong> when you're ready.
                </p>
              </div>
              <button
                className={`button button-primary ${styles.spotlight}`}
                ref={action}
                type="button"
                aria-describedby="instruction"
                onClick={() => setStop(3)}
              >
                Start Scenario
              </button>
            </div>
          ) : (
            <div
              className={styles.playback}
              data-stop={stop}
              data-guided-panel={
                stop === 5 || stop === 6 || results || undefined
              }
            >
              <ScenarioStage
                stageRef={stage}
                source={challenge.setup.kind}
                controlsInert={stop === 3 || stop === 4 || reviewing}
                fullscreenDisabled={decision || results || reviewing}
                replayDisabled={results}
                results={
                  results &&
                  answer && (
                    <ResultsPanel
                      options={challenge.options}
                      answer={answer}
                      continueButton={
                        stop === 7
                          ? { inert: true }
                          : {
                              ref: action,
                              "aria-describedby": "instruction",
                            }
                      }
                      onContinue={() => setStop(9)}
                    />
                  )
                }
                decision={
                  decision && (
                    <DecisionPanel
                      question={challenge.question}
                      options={challenge.options}
                      selectedOptionId={selection}
                      pending={false}
                      error={null}
                      onSelect={(id) => {
                        if (stop !== 5 && stop !== 6) return;
                        setSelection(id);
                        setStop(6);
                      }}
                      onSubmit={
                        stop === 5 || stop === 6 ? () => playClip(7) : undefined
                      }
                    />
                  )
                }
                onReplay={() => {
                  if (stop === 5 || stop === 6) playClip(stop);
                }}
                overlayContent={
                  <>
                    {!reviewing && exit}
                    {stop !== null && !reviewing && (
                      <div
                        ref={instruction}
                        className={styles.guide}
                        aria-live="polite"
                      >
                        <div id="instruction">
                          <span className={styles.count}>{stop} of 13</span>
                          {stop === 3 ? (
                            <>
                              <h1>You're in control</h1>
                              <p>
                                Here you can adjust the volume, pause the video
                                or enter fullscreen.
                              </p>
                              <p>
                                Pay attention to what's happening. You'll soon
                                have to make a decision!
                              </p>
                            </>
                          ) : stop === 4 ? (
                            <>
                              <h1>Missed something?</h1>
                              <p>
                                You can replay the footage as many times as you
                                need before making your decision.
                              </p>
                            </>
                          ) : stop === 5 ? (
                            <>
                              <h1>What would you do?</h1>
                              <p>
                                Put yourself in TenZ's shoes. Read the situation
                                and choose what you would do next.
                              </p>
                              <p>{click} on an answer to select it.</p>
                            </>
                          ) : stop === 6 ? (
                            <>
                              <h1>Happy with your decision?</h1>
                              <p>You can still change your answer.</p>
                              <p>
                                {click} <strong>Lock in your call</strong> to
                                see what TenZ did.
                              </p>
                            </>
                          ) : stop === 7 ? (
                            <>
                              <h1>How did you do?</h1>
                              <p>
                                <strong>You</strong> marks your decision.{" "}
                                <strong>Pro</strong> marks what TenZ actually
                                did.
                              </p>
                              <p>
                                You don't have to match the pro to make a good
                                decision!
                              </p>
                              <p>
                                {answer?.matchesPro
                                  ? "You made the same call as TenZ! Let's find out what made it work."
                                  : "You made a different call, and it's still defensible. Let's find out why."}
                              </p>
                            </>
                          ) : (
                            <>
                              <h1>Let's break it down</h1>
                              <p>
                                {click} <strong>Continue</strong> to discover
                                the reasoning behind your decision.
                              </p>
                            </>
                          )}
                        </div>
                        {explanation && (
                          <button
                            ref={action}
                            type="button"
                            aria-describedby="instruction"
                          >
                            {touch ? "Tap" : "Left-click"} anywhere to continue
                          </button>
                        )}
                      </div>
                    )}
                  </>
                }
              >
                <div className={styles.media} inert={stop !== null}>
                  {unavailable ? (
                    <>
                      <div className="scenario-preview">
                        <p id="video-error">This video is unavailable.</p>
                      </div>
                      {stop === null && (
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
                      autoplay={stop === null}
                      holdSetupStart={stop === 3}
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
                            current.stop === null && !current.unavailable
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
          <section className="scenario-context" aria-label="The situation">
            <p className="scenario-situation">{challenge.context}</p>
          </section>
          {reviewing && answer && (
            <>
              {stop === 9 && reviewGuide}
              <FeedbackPanel
                challenge={challenge}
                answer={answer}
                headingRef={heading}
                headingId="analysis"
                headingDescription={stop === 9 ? "instruction" : undefined}
                beforeDetails={stop === 10 && reviewGuide}
                detailsTabIndex={-1}
                expandOptions
              />
              {stop === 11 && reviewGuide}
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
                  stop === 13
                    ? { ref: action, "aria-describedby": "instruction" }
                    : { tabIndex: -1 }
                }
                onNext={() => {
                  if (stop === 13) onFinish();
                }}
                nextLabel="Finish session"
              />
              {stop === 13 && reviewGuide}
            </>
          )}
        </div>
      )}
    </main>
  );
}
