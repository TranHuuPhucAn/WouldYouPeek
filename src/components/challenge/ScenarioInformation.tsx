"use client";

import {
  useLayoutEffect,
  useEffect,
  useId,
  useRef,
  useState,
  type Ref,
} from "react";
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
  firstButtonRef,
  describedBy,
  onOpen,
}: {
  firstButtonRef?: Ref<HTMLButtonElement>;
  describedBy?: string;
  onOpen?: () => void;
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
  const inline = useRef<HTMLDivElement>(null);
  const [screen, setScreen] = useState<Element | null>(null);
  useLayoutEffect(() => {
    if (active && screen) onOpen?.();
  }, [active, screen, onOpen]);
  useLayoutEffect(() => {
    const panel = grid.current?.closest(".scenario-panel");
    if (!panel || typeof ResizeObserver === "undefined") return;
    const update = () =>
      setScreen(
        getComputedStyle(panel).gridRowStart === "picture"
          ? panel.closest(".scenario-screen")
          : inline.current,
      );
    update();
    const observer = new ResizeObserver(update);
    observer.observe(panel);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const popup = card.current;
    const button = grid.current?.querySelector('[aria-expanded="true"]');
    const panel = button?.closest("section");
    if (!panel || !button || !popup || screen === inline.current) return;
    const place = () => {
      const bounds = panel.getBoundingClientRect();
      const trigger = button.getBoundingClientRect();
      const y =
        trigger.top - bounds.top + (trigger.height - popup.offsetHeight) / 2;
      popup.style.top =
        Math.max(8, Math.min(y, bounds.height - popup.offsetHeight - 8)) + "px";
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(panel);
    observer.observe(popup);
    panel.addEventListener("scroll", place);
    return () => {
      panel.removeEventListener("scroll", place);
      observer.disconnect();
    };
  }, [screen, active]);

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
    function focusTrigger() {
      grid.current
        ?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')
        ?.focus();
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      focusTrigger();
      close();
    }
    function fullscreenChanged() {
      if (document.fullscreenElement) return;
      if (
        card.current?.contains(document.activeElement) ||
        (pin && document.activeElement === document.body)
      )
        focusTrigger();
      close();
    }
    document.addEventListener("fullscreenchange", fullscreenChanged);
    document.addEventListener("click", dismiss, true);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("fullscreenchange", fullscreenChanged);
      document.removeEventListener("click", dismiss, true);
      document.removeEventListener("keydown", escape);
    };
  }, [active, pending, pin]);

  const linkedSource =
    challenge.source?.kind === "youtube"
      ? challenge.source.url
      : challenge.source?.creditUrl;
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

  return (
    <div className="scenario-information">
      <div
        className="information-grid"
        role="group"
        aria-label="Scenario information"
        aria-describedby={describedBy}
        data-information=""
        ref={grid}
      >
        {topics.map((topic, index) => (
          <button
            ref={index === 0 ? firstButtonRef : undefined}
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
            <span role="presentation" />
          </button>
        ))}
      </div>
      <div ref={inline} />
      {active &&
        screen &&
        createPortal(
          <div
            ref={card}
            id={id}
            className="information-card"
            data-information=""
            role="region"
            aria-label={active}
            tabIndex={active === "Source" && linkedSource ? -1 : 0}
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
