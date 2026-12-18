import Head from "next/head";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ScenarioHeader } from "@/components/challenge/ScenarioHeader";
import { ScenarioPlayback } from "@/components/challenge/ScenarioPlayback";
import { ScenarioStage } from "@/components/challenge/ScenarioStage";
import { ScenarioCardButton } from "@/components/library/ScenarioCard";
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

export default function Tutorial({
  indexable,
  challenge,
}: ReturnType<typeof getStaticProps>["props"]) {
  const [stop, setStop] = useState(1);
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
  const stage = useRef<HTMLDivElement>(null);
  const playback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    action.current?.focus({ preventScroll: true });
    (playback.current ?? action.current)?.scrollIntoView?.({
      block: "center",
      behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }, [stop]);

  return (
    <main
      className={styles.tutorial}
      lang="en"
      onClickCapture={(event) => {
        if (
          stop === 3 ||
          !(event.target instanceof Element) ||
          event.target.closest("a") ||
          action.current?.contains(event.target)
        )
          return;
        const still = window.matchMedia?.(
          "(prefers-reduced-motion: reduce)",
        ).matches;
        action.current?.animate?.(
          {
            outline: "3px solid #fff4e8",
            outlineOffset: still ? "5px" : ["3px", "10px", "3px"],
          },
          { duration: 450, easing: "ease-in-out" },
        );
      }}
    >
      <Head>
        <title>Tutorial · Would You Peek?</title>
        {!indexable && <meta name="robots" content="noindex,nofollow" />}
      </Head>
      <Link className={styles.exit} href="/">
        Exit tutorial
      </Link>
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
        <div className="scenario-player">
          <ScenarioHeader challenge={challenge} phase="setup" preview />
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
            <div className={styles.paused} ref={playback}>
              <div inert>
                <ScenarioStage
                  stageRef={stage}
                  source={challenge.setup.kind}
                  onReplay={() => {}}
                >
                  <ScenarioPlayback
                    challenge={challenge}
                    mode="setup"
                    analysisVisible={false}
                    playbackKey="opening"
                    autoplay={false}
                    holdSetupStart
                    onPlaybackEvent={() => {}}
                    onReadAnalysis={() => {}}
                  />
                </ScenarioStage>
              </div>
              <div className={styles.guide} aria-live="polite">
                <div id="instruction">
                  <span className={styles.count}>3 of 13</span>
                  <h1>You're in control</h1>
                  <p>
                    Here you can adjust the volume, pause the video or enter
                    fullscreen.
                  </p>
                  <p>
                    Pay attention to what's happening. You'll soon have to make
                    a decision!
                  </p>
                </div>
                <button
                  ref={action}
                  type="button"
                  aria-describedby="instruction"
                >
                  {touch ? "Tap" : "Left-click"} anywhere to continue
                </button>
              </div>
            </div>
          )}
          <section className="scenario-context" aria-label="The situation">
            <p className="scenario-situation">{challenge.context}</p>
          </section>
        </div>
      )}
    </main>
  );
}
