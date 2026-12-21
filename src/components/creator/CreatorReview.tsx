"use client";
import { useState } from "react";
import Link from "next/link";
import type {
  CreatorCommand,
  CreatorReviewPreview,
  CreatorScenarioSnapshot,
  PublishDraftRequest,
  ReviewChecklist,
  ReviewDraftRequest,
} from "@/contracts/creator";
import { REVIEW_CHECKLIST_KEYS } from "@/contracts/creator";
import {
  getCreatorReview,
  getCreatorScenario,
  publishCreatorScenario,
  reviewCreatorScenario,
  unpublishCreatorScenario,
} from "@/lib/client/creator-api";
import { validateCreatorContinuity } from "@/lib/client/creator-validation";
import { useReviewCommand } from "./use-review-command";
import { ScenarioPreview } from "./ScenarioPreview";
import { PublicationControls } from "./PublicationControls";
import { CreatorStatus } from "./CreatorStatus";
import { fieldId } from "./EditorFields";
import { fieldLabel } from "./scenario-sections";
import { ReviewChecklist as EditorialChecklist } from "./ReviewControls";
import styles from "./Review.module.css";
const labels: Record<keyof ReviewChecklist, string> = {
  povInformationChecked:
    "The scenario uses only information available to the player.",
  setupSpoilersChecked:
    "The setup and question do not reveal the later outcome.",
  pauseTimingChecked:
    "I checked that the pause occurs before the decision is revealed.",
  continuationChecked:
    "I played the continuation and checked the observed action and playback.",
  normalSpeedAudioChecked:
    "I listened at normal speed and checked source audio for spoilers, or accounted for a silent recording.",
  alternativeChoicesChecked:
    "I reviewed each alternative, its assumptions, risks and uncertainties.",
  sourceAttributionChecked:
    "I checked the source credit, player and round information.",
};
const emptyChecklist = () =>
  Object.fromEntries(
    REVIEW_CHECKLIST_KEYS.map((key) => [key, false]),
  ) as ReviewChecklist;
type Command =
  | { kind: "review"; input: ReviewDraftRequest }
  | { kind: "publish"; input: PublishDraftRequest }
  | { kind: "unpublish"; input: CreatorCommand };
export function CreatorReview({
  initial,
  initialPreview,
  initialError,
  youtubeOnly = false,
  viewerId,
}: {
  initial: CreatorScenarioSnapshot;
  initialPreview: CreatorReviewPreview | null;
  initialError?: string;
  youtubeOnly?: boolean;
  viewerId: string;
}) {
  const saved = initialPreview?.scenario ?? initial;
  const [scenario, setScenario] = useState(saved),
    [preview, setPreview] = useState(initialPreview),
    [checklist, setChecklist] = useState<ReviewChecklist>(
      saved.review?.checklist ?? emptyChecklist,
    );
  const {
    action,
    pending,
    invalid,
    feedback,
    error,
    notice,
    setNotice,
    conflict,
    setConflict,
    retry,
    run,
  } = useReviewCommand<Command>(viewerId, "scenario", initialError);
  const unresolved = !!retry;
  function execute(next: Command) {
    return run(next, async (signal) => {
      const result =
        next.kind === "review"
          ? await reviewCreatorScenario(initial.id, next.input, signal)
          : next.kind === "publish"
            ? await publishCreatorScenario(initial.id, next.input, signal)
            : await unpublishCreatorScenario(initial.id, next.input, signal);
      if (signal.aborted) return;
      validateCreatorContinuity(result.scenario, scenario);
      // A retry returns the original receipt with the latest owner snapshot.
      // Publication and withdrawal can supersede it without editing the draft.
      const superseded =
        result.scenario.revision !== next.input.expectedRevision + 1 ||
        result.scenario.draft.revision !== scenario.draft.revision ||
        (next.kind === "publish" &&
          (result.scenario.publication.state !== "published" ||
            result.scenario.publication.currentVersion !==
              result.publishedVersion));
      setScenario(result.scenario);
      if (superseded) {
        setPreview(null);
        setChecklist(emptyChecklist());
        setConflict(true);
        setNotice(
          "The action was saved, but the draft or publication has since changed. Reload the latest review to continue.",
        );
      } else {
        // Review/publication changes the owner revision, while this preview's draft stays identical.
        setPreview((saved) =>
          saved ? { ...saved, scenario: result.scenario } : null,
        );
        setChecklist(result.scenario.review?.checklist ?? emptyChecklist());
        setConflict(false);
        setNotice(
          next.kind === "review"
            ? "Saved revision reviewed. You can publish it now."
            : next.kind === "publish"
              ? result.scenario.publication.operatorVisibility.hidden
                ? "Publication saved. Only the operator can restore visibility."
                : `“${result.scenario.draft.content.title}” is now visible in the Library.`
              : "Scenario withdrawn. Players can still resume and review saved practice.",
        );
      }
    });
  }
  function reloadReview() {
    return run(null, async (signal) => {
      const latest = await getCreatorScenario(initial.id, signal);
      validateCreatorContinuity(latest, scenario);
      const nextPreview =
        latest.readiness.canReview &&
        !(youtubeOnly && latest.draft.content.source.kind === "uploaded")
          ? await getCreatorReview(initial.id, latest.revision, signal)
          : null;
      if (signal.aborted) return;
      const saved = nextPreview?.scenario ?? latest;
      setScenario(saved);
      setPreview(nextPreview);
      setChecklist(saved.review?.checklist ?? emptyChecklist());
      setConflict(false);
      setNotice(null);
    });
  }
  const base = () => ({
    requestId: crypto.randomUUID(),
    expectedRevision: scenario.revision,
  });
  const canReview = scenario.readiness.canReview && !!preview && !conflict;
  const unsupported =
    youtubeOnly && scenario.draft.content.source.kind === "uploaded";
  if (invalid)
    return (
      <p role="status">Your creator session has changed. Refreshing access…</p>
    );
  return (
    <div className={`creator-review ${styles.review}`}>
      <header className={`product ${styles.header}`}>
        <Link href={`/creator/scenarios/${initial.id}`} prefetch={false}>
          ← Edit draft
        </Link>
        <p>Scenario review · Saved revision {scenario.draft.revision}</p>
        <h1>{scenario.draft.content.title || "Untitled scenario"}</h1>
        <CreatorStatus
          publication={scenario.publication}
          reviewed={!!scenario.review}
          canReview={scenario.readiness.canReview}
        />
      </header>
      {unsupported && (
        <section className={`product ${styles.warning}`}>
          <h2>Replace this recording to continue.</h2>
          <p>
            Your draft is saved. Choose a YouTube link in Source before
            reviewing or publishing.
          </p>
        </section>
      )}
      {!scenario.readiness.canReview && (
        <section className={`product ${styles.warning}`}>
          <h2>Complete the draft before review</h2>
          <ul>
            {scenario.readiness.issues.map((issue, index) => (
              <li key={index}>
                <Link
                  prefetch={false}
                  href={`/creator/scenarios/${initial.id}#${fieldId(issue.path)}`}
                >
                  {fieldLabel(issue.path)} · {issue.message}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {preview && (
        <ScenarioPreview
          key={`${viewerId}-${scenario.id}-${scenario.draft.revision}`}
          preview={preview}
        />
      )}
      <div className={`product ${styles.controls}`}>
        <EditorialChecklist
          keys={REVIEW_CHECKLIST_KEYS}
          labels={labels}
          checklist={checklist}
          onChange={setChecklist}
          reviewed={!!scenario.review}
          pending={action === "review"}
          disabled={pending || unresolved || !canReview}
          onReview={() =>
            void execute({
              kind: "review",
              input: { ...base(), checklist: { ...checklist } },
            })
          }
        >
          Play the saved recording in Creator Preview and try each choice.
          Saving changes to this draft requires a fresh review.
        </EditorialChecklist>
        <PublicationControls
          scenario={scenario}
          disabled={pending || unresolved || conflict}
          publishing={action === "publish"}
          unsupported={unsupported}
          uncertain={conflict || unresolved || action === "unpublish"}
          onPublish={() => {
            if (canReview && scenario.review)
              void execute({
                kind: "publish",
                input: { ...base(), reviewId: scenario.review.id },
              });
          }}
          onUnpublish={() => void execute({ kind: "unpublish", input: base() })}
        >
          {(error || notice) && (
            <div
              className={
                error
                  ? styles.error
                  : conflict
                    ? styles.warning
                    : styles.success
              }
              tabIndex={-1}
              ref={feedback}
              role={error ? "alert" : "status"}
            >
              <p>{error ?? notice}</p>
              {(conflict || error) && (
                <button
                  className="secondary-action"
                  disabled={pending}
                  aria-busy={pending}
                  onClick={() => {
                    if (retry) void execute(retry);
                    else void reloadReview();
                  }}
                >
                  {unresolved
                    ? "Retry the same action"
                    : "Reload latest review"}
                </button>
              )}
            </div>
          )}
        </PublicationControls>
      </div>
    </div>
  );
}
