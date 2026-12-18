import { PanelOptions } from "./PanelOptions";
import { useId } from "react";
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
  information,
  onContinue,
}: {
  options: ChallengeOption[];
  answer: Pick<AnswerResponse, "selectedOptionId" | "observedAction"> & {
    optionFeedback: { optionId: string; assessment: Assessment | null }[];
  };
  information?: React.ReactNode;
  onContinue: () => void;
}) {
  const headingId = useId();

  return (
    <section className="results-panel" aria-labelledby={headingId}>
      <PanelOptions
        footer={
          <>
            <button
              className="button button-primary"
              onClick={async (event) => {
                if (document.fullscreenElement?.contains(event.currentTarget)) {
                  try {
                    await document.exitFullscreen();
                  } catch {
                    if (document.fullscreenElement) return;
                  }
                }
                onContinue();
              }}
            >
              Continue <span aria-hidden="true">→</span>
            </button>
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
