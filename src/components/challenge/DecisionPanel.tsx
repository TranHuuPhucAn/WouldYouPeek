"use client";

import { PanelOptions } from "./PanelOptions";
import { useEffect, useId, useRef, type ComponentPropsWithRef } from "react";
import type { ChallengeOption } from "@/contracts/challenge";

type Props = {
  information?: React.ReactNode;
  question?: string;
  options: ChallengeOption[];
  selectedOptionId: string | null;
  pending: boolean;
  choicesInert?: boolean;
  error: string | null;
  onSelect: (id: string) => void;
  onSubmit?: () => void;
  submitButton?: Pick<
    ComponentPropsWithRef<"button">,
    "ref" | "aria-describedby"
  >;
  onRetry?: () => void;
  onReplay?: () => void;
};

export function DecisionPanel({
  information,
  question,
  options,
  selectedOptionId,
  pending,
  choicesInert,
  error,
  onSelect,
  onSubmit,
  submitButton,
  onRetry,
  onReplay,
}: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  const headingId = useId();
  const errorId = useId();

  useEffect(() => {
    if (onSubmit) heading.current?.focus();
  }, []);

  return (
    <section className="decision-panel" aria-labelledby={headingId}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (selectedOptionId && !pending) onSubmit?.();
        }}
      >
        <PanelOptions
          footer={
            <>
              {onSubmit && (
                <div className="decision-footer">
                  <span>Choose before seeing the outcome.</span>
                  <button
                    {...submitButton}
                    className="button button-primary"
                    disabled={!selectedOptionId || pending}
                    type="submit"
                  >
                    {pending ? "Submitting…" : "Lock in your call"}
                    <span aria-hidden="true">→</span>
                  </button>
                </div>
              )}

              {information}
            </>
          }
        >
          <div className="section-heading">
            <div>
              <span className="eyebrow">YOUR MOVE</span>
              <h2 id={headingId} ref={heading} tabIndex={-1}>
                {question ?? "What’s your call?"}
              </h2>
            </div>
            {onReplay && (
              <button
                className="text-button"
                type="button"
                onClick={onReplay}
                disabled={pending}
              >
                ↺ Replay setup
              </button>
            )}
          </div>
          <fieldset
            inert={choicesInert}
            disabled={pending}
            aria-describedby={error ? errorId : undefined}
          >
            <legend className="sr-only">Choose your action</legend>
            <div className="option-list">
              {options.map((option, index) => (
                <label
                  className={`option-card ${selectedOptionId === option.id ? "is-selected" : ""}`}
                  key={option.id}
                >
                  <input
                    type="radio"
                    name="action"
                    value={option.id}
                    checked={selectedOptionId === option.id}
                    onChange={() => onSelect(option.id)}
                  />
                  <span className="option-number" aria-hidden="true">
                    0{index + 1}
                  </span>
                  <span className="option-label">{option.label}</span>
                  <span className="radio-mark" aria-hidden="true" />
                </label>
              ))}
            </div>
          </fieldset>
          {error && (
            <p className="inline-error" id={errorId} role="alert">
              {error}{" "}
              {onRetry && (
                <button type="button" className="text-button" onClick={onRetry}>
                  Retry save
                </button>
              )}
            </p>
          )}
        </PanelOptions>
      </form>
    </section>
  );
}
