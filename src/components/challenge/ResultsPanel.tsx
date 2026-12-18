import { PanelOptions } from "./PanelOptions";
import {
  useId,
  useState,
  type ComponentPropsWithRef,
  type ReactNode,
} from "react";
import type {
  AnswerResponse,
  Assessment,
  ChallengeOption,
} from "@/contracts/challenge";

const labels: Record<Assessment, string> = {
  recommended: "Preferred",
  reasonable: "Defensible",
  risky: "Risky",
};

export function ResultsPanel({
  options,
  answer,
  continueButton,
  afterContinue,
  information,
  analysisVisible = false,
  onContinue,
}: {
  options: ChallengeOption[];
  answer: Pick<AnswerResponse, "selectedOptionId" | "observedAction"> & {
    optionFeedback: { optionId: string; assessment: Assessment | null }[];
  };
  continueButton?: Pick<
    ComponentPropsWithRef<"button">,
    "ref" | "aria-describedby" | "inert"
  >;
  information?: React.ReactNode;
  analysisVisible?: boolean;
  onContinue: () => void;
  afterContinue?: ReactNode;
}) {
  const headingId = useId();
  const [exitingFullscreen, setExitingFullscreen] = useState(false);

  return (
    <section className="results-panel" aria-labelledby={headingId}>
      <PanelOptions
        footer={
          <>
            <button
              {...continueButton}
              className="button button-primary"
              disabled={analysisVisible || exitingFullscreen}
              onClick={async (event) => {
                const button = event.currentTarget;
                if (document.fullscreenElement?.contains(button)) {
                  setExitingFullscreen(true);
                  try {
                    await document.exitFullscreen();
                  } catch {
                    // Escape can finish the exit before this request settles.
                  } finally {
                    setExitingFullscreen(false);
                  }
                  if (document.fullscreenElement || !button.isConnected) return;
                }
                onContinue();
              }}
            >
              Continue <span aria-hidden="true">→</span>
            </button>
            {afterContinue}
            {information}
          </>
        }
      >
        <h2 id={headingId}>Results</h2>
        <ul className="results-options" role="list">
          {options.map((option) => {
            const assessment = answer.optionFeedback.find(
              (feedback) => feedback.optionId === option.id,
            )?.assessment;

            return (
              <li key={option.id}>
                <span>{option.label}</span>
                <div className="result-labels">
                  {assessment && (
                    <span className={`assessment ${assessment}`}>
                      {labels[assessment]}
                    </span>
                  )}
                  {answer.selectedOptionId === option.id && <span>You</span>}
                  {answer.observedAction?.optionId === option.id && (
                    <span>Pro</span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </PanelOptions>
    </section>
  );
}
