"use client";
import { useEffect, useRef, useState } from "react";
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
import { ApiClientError } from "@/lib/client/api-response";
import { invalidateAccountView } from "@/components/auth/AuthStateSync";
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
    ),
    [action, setAction] = useState<Command["kind"] | "reload" | null>(null),
    [error, setError] = useState<string | null>(initialError ?? null),
    [unresolved, setUnresolved] = useState(false),
    [conflict, setConflict] = useState(!!initialError),
    [invalid, setInvalid] = useState(false),
    [notice, setNotice] = useState<string | null>(null);
  const pending = action !== null;
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    feedback.current?.focus();
  }, [error, notice]);
  const request = useRef<AbortController | null>(null),
    command = useRef<Command | null>(null),
    valid = useRef(true),
    current = useRef(scenario),
    owner = useRef(viewerId);
  current.current = scenario;
  useEffect(() => {
    valid.current = true;
    const invalidate = () => {
      valid.current = false;
      request.current?.abort();
      command.current = null;
      setPreview(null);
      setInvalid(true);
    };
    window.addEventListener("wyp:identity-invalidated", invalidate);
    return () => {
      valid.current = false;
      request.current?.abort();
      window.removeEventListener("wyp:identity-invalidated", invalidate);
    };
  }, []);
  useEffect(() => {
    if (owner.current !== viewerId) {
      valid.current = false;
      request.current?.abort();
      setInvalid(true);
      setPreview(null);
    }
  }, [viewerId]);
  function authFailure(error: unknown) {
    if (error instanceof ApiClientError && [401, 403].includes(error.status)) {
      invalidateAccountView();
      return true;
    }
    return false;
  }
  async function execute(next: Command) {
    if (request.current || !valid.current) return;
    const controller = new AbortController();
    request.current = controller;
    command.current = next;
    setAction(next.kind);
    setError(null);
    setNotice(null);
    try {
      const result =
        next.kind === "review"
          ? await reviewCreatorScenario(
              initial.id,
              next.input,
              controller.signal,
            )
          : next.kind === "publish"
            ? await publishCreatorScenario(
                initial.id,
                next.input,
                controller.signal,
              )
            : await unpublishCreatorScenario(
                initial.id,
                next.input,
                controller.signal,
              );
      if (controller.signal.aborted || !valid.current) return;
      validateCreatorContinuity(result.scenario, current.current);
      // A retry returns the original receipt with the latest owner snapshot.
      // Publication and withdrawal can supersede it without editing the draft.
      const superseded =
        result.scenario.revision !== next.input.expectedRevision + 1 ||
        result.scenario.draft.revision !== current.current.draft.revision ||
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
      command.current = null;
      setUnresolved(false);
    } catch (error) {
      if (controller.signal.aborted || !valid.current || authFailure(error))
        return;
      const rejected =
        error instanceof ApiClientError &&
        error.status >= 400 &&
        error.status < 500;
      const stale = error instanceof ApiClientError && error.status === 409;
      if (rejected) command.current = null;
      setUnresolved(!rejected);
      setConflict(stale);
      setError(
        stale
          ? "This saved revision or review has changed. Reload and review the latest draft."
          : rejected
            ? error.message
            : "We couldn’t confirm this action. Retry the same action to safely recover its result.",
      );
    } finally {
      if (request.current === controller) {
        request.current = null;
        setAction(null);
      }
    }
  }
  async function reloadReview() {
    if (request.current || !valid.current || command.current) return;
    const controller = new AbortController();
    request.current = controller;
    setAction("reload");
    setNotice(null);
    setError(null);
    try {
      const latest = await getCreatorScenario(initial.id, controller.signal);
      validateCreatorContinuity(latest, current.current);
      const nextPreview =
        latest.readiness.canReview &&
        !(youtubeOnly && latest.draft.content.source.kind === "uploaded")
          ? await getCreatorReview(
              initial.id,
              latest.revision,
              controller.signal,
            )
          : null;
      if (controller.signal.aborted || !valid.current) return;
      const saved = nextPreview?.scenario ?? latest;
      setScenario(saved);
      setPreview(nextPreview);
      setChecklist(saved.review?.checklist ?? emptyChecklist());
      setConflict(false);
      setNotice(null);
    } catch (error) {
      if (!controller.signal.aborted && valid.current && !authFailure(error))
        setError("The latest review couldn’t load. Try again.");
    } finally {
      if (request.current === controller) {
        request.current = null;
        setAction(null);
      }
    }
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
                    if (unresolved && command.current)
                      void execute(command.current);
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
