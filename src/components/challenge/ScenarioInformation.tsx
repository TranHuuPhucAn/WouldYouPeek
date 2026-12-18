"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ChallengeDetail } from "@/contracts/challenge";
import { SourceAttribution } from "./SourceAttribution";
import { LinkedNote } from "./ScenarioContext";

const icons = {
  Situation: "M12 8h.01M12 12v5M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0",
  "Known facts": "m3 6 2 2 4-4m-6 12 2 2 4-4M12 6h9m-9 10h9",
  Unknowns: "M8 8a4 4 0 1 1 6 3.5Q12 13 12 15m0 4h.01",
  Source: "M14 3h7v7M21 3 10 14M10 5H4v15h15v-6",
};
type Topic = keyof typeof icons;

function facts(items?: string[]) {
  const populated = items?.filter((item) => item.trim());
  return populated?.length ? (
    <ul>
      {populated.map((item, index) => (
        <li key={index}>{item}</li>
      ))}
    </ul>
  ) : null;
}

export function ScenarioInformation({
  challenge,
}: {
  challenge: Pick<
    ChallengeDetail,
    "context" | "knownFacts" | "unknowns" | "source" | "linkedScenarioId"
  >;
}) {
  const [pin, setPin] = useState<Topic | null>(null);
  const [preview, setPreview] = useState<Topic | null>(null);
  const [hover, setHover] = useState<Topic | "card" | null>(null);
  const [focused, setFocused] = useState<Topic | null>(null);
  const active = pin ?? preview;
  const pending = hover !== "card" && hover !== active ? hover : null;
  function close() {
    setHover(null);
    setPin(null);
    setPreview(null);
    setFocused(null);
  }
  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => {
      if (!grid.current?.closest('[data-panel="closing"]')) {
        setFocused(null);
        setPreview(pending);
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [pending]);

  useEffect(() => {
    if (!preview || hover || focused === preview) return;
    const timer = window.setTimeout(() => setPreview(null), 180);
    return () => window.clearTimeout(timer);
  }, [preview, hover, focused]);

  const grid = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!active && !pending) return;
    function dismiss(event: MouseEvent) {
      const target = event.target;
      if (
        target instanceof Node &&
        !grid.current?.contains(target) &&
        !card.current?.contains(target)
      )
        close();
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      grid.current
        ?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')
        ?.focus();
      close();
    }
    document.addEventListener("click", dismiss, true);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("click", dismiss, true);
      document.removeEventListener("keydown", escape);
    };
  }, [active, pending]);

  const content = {
    Situation: (challenge.context.trim() || challenge.linkedScenarioId) && (
      <>
        {challenge.context.trim() && <p>{challenge.context}</p>}
        {challenge.linkedScenarioId && <LinkedNote />}
      </>
    ),
    "Known facts": facts(challenge.knownFacts),
    Unknowns: facts(challenge.unknowns),
    Source: challenge.source && <SourceAttribution source={challenge.source} />,
  };
  const topics = (Object.keys(content) as Topic[]).filter(
    (topic) => content[topic],
  );
  if (!topics.length) return null;

  const screen = grid.current?.closest(".scenario-screen");
  return (
    <div className="scenario-information">
      <div
        className="information-grid"
        role="group"
        aria-label="Scenario information"
        ref={grid}
      >
        {topics.map((topic) => (
          <button
            key={topic}
            type="button"
            aria-expanded={active === topic}
            aria-controls={active === topic ? id : undefined}
            aria-pressed={pin === topic}
            data-pending={pending === topic || undefined}
            onPointerEnter={(event) => {
              if (event.pointerType === "mouse" && !pin) setHover(topic);
            }}
            onPointerLeave={() => setHover(null)}
            onClick={() => {
              close();
              if (pin !== topic) setPin(topic);
            }}
          >
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d={icons[topic]} />
            </svg>
            {topic}
          </button>
        ))}
      </div>
      {active &&
        screen &&
        createPortal(
          <div
            ref={card}
            id={id}
            className="information-card"
            role="region"
            aria-label={active}
            tabIndex={-1}
            onPointerEnter={() => setHover("card")}
            onPointerLeave={() => setHover(null)}
            onFocus={() => setFocused(active)}
            onBlur={() => setFocused(null)}
          >
            <h3>{active}</h3>
            {content[active]}
          </div>,
          screen,
          active,
        )}
    </div>
  );
}
