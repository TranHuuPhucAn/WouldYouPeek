"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ValidationIssue } from "@/contracts/creator";
import { isUuid } from "@/lib/validation";
import { ApiClientError } from "@/lib/client/api-response";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  createEmptyDraft,
  validatePublishContent,
  parseVideoCredit,
  parseYouTubeSource,
  type VideoCredit,
} from "@/lib/creator/content";
import { hasConfirmedMarks, MarkAndReview, type Marks } from "./MarkAndReview";
import { YouTubeScenarioPlayer } from "../challenge/YouTubeScenarioPlayer";
import { BasicInformation } from "./BasicInformation";
import { SourceAndRound, roundNumber } from "./SourceAndRound";
import {
  describeYouTubeError,
  loadYouTubeApi,
  type YouTubePlayer,
} from "@/lib/video/youtube-api";

import {
  createCreatorScenario,
  getVideoCredit,
} from "@/lib/client/creator-api";
import { emptyChoice } from "./DecisionFields";
import { ContinuationAndResult } from "./ContinuationAndResult";
import { SetupAndDecision } from "./SetupAndDecision";

import styles from "./creation.module.css";

import {
  creationKey,
  recoverCreation,
  clearCreation,
  labels,
  sections,
  steps,
  type CreationSection,
  type ScenarioCreationState,
} from "./creation-storage";

const fieldNames: Record<string, string> = {
  title: "Scenario title",
  topic: "Training topic",
  context: "Player-visible context",
  question: "Decision question",
  takeaway: "Learning takeaway",
  outcomeText: "Recorded outcome",
  "source.title": "Video title",
  "source.uploader": "Channel",
  "source.player": "Player in the recording",
  "source.side": "Player’s side",
  "source.score": "Current Score",
  "source.round": "Current Score",
  "media.setupAlt": "Setup description",
  "media.decisionAlt": "Decision Point description",
  "media.revealAlt": "Continuation description",
  "observedAction.optionId": "Observed pro choice",
  "observedAction.description": "What the pro actually did",
  "analysis.rationale": "Reasoning and assumptions",
};

function creationError({ path, message, code }: ValidationIssue) {
  let section: CreationSection = "result";
  if (path.startsWith("source.")) section = "source";
  else if (path.startsWith("media.") && path.endsWith("Seconds"))
    section = "marks";
  else if (["title", "topic", "context", "analysis.author"].includes(path))
    section = "basic";
  else if (
    /^(question|knownFacts|unknowns|media\.(setupAlt|decisionAlt)|options\.\d+\.label)/.test(
      path,
    )
  )
    section = "decision";
  const field =
    fieldNames[path] ??
    path
      .replace(/^source\./, "")
      .replace(
        /^options\.(\d+)\./,
        (_, index) => `Choice ${Number(index) + 1} `,
      )
      .replaceAll(".", " ")
      .replace(/([a-z])([A-Z])/g, "$1 $2");
  return `${labels[section]} · ${field.charAt(0).toUpperCase() + field.slice(1)} — ${code === "REQUIRED" ? "Complete this field to create your scenario." : message}`;
}

function emptyCreation(): ScenarioCreationState {
  return {
    section: "source",
    draft: { ...createEmptyDraft(), options: [emptyChoice(), emptyChoice()] },
    url: "",
    details: { player: "", agent: "", map: "", matchType: null, side: null },
    score: { team: "", opponents: "" },
    credit: null,
  };
}

export function NewScenario({
  creatorId,
  onBack,
}: {
  creatorId?: string;
  onBack: (refresh: boolean) => void;
}) {
  const router = useRouter();
  const key = creationKey(creatorId);
  const [initial] = useState(() => recoverCreation(key) ?? emptyCreation());
  const started = useRef(!!initial.requestId);
  const [requestId] = useState(() =>
    isUuid(initial.requestId) ? initial.requestId : crypto.randomUUID(),
  );
  const [conflict, setConflict] = useState(false);
  const [createdScenarioId, setCreatedScenarioId] = useState<string>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [url, setUrl] = useState(initial.url);
  const [details, setDetails] = useState(initial.details);
  const [score, setScore] = useState(initial.score);
  const [verifiedCredit, setVerifiedCredit] = useState(initial.credit);
  const [lookup, setLookup] = useState<Partial<VideoCredit>>({});
  const [edits, setEdits] = useState<Partial<VideoCredit>>(
    initial.credit ?? {},
  );
  const credit = useMemo(
    () => verifiedCredit && { ...verifiedCredit, ...lookup, ...edits },
    [verifiedCredit, lookup, edits],
  );
  const [section, setSection] = useState(initial.section);
  const [furthest, setFurthest] = useState(() =>
    Math.max(
      steps.indexOf(initial.section),
      steps.indexOf(initial.furthest ?? "source"),
    ),
  );
  const [timingReady, setTimingReady] = useState(false);
  const position = steps.indexOf(section);
  function visit(next: CreationSection) {
    setError("");
    setSection(next);
    setFurthest((previous) => Math.max(previous, steps.indexOf(next)));
  }
  const [draft, setDraft] = useState(initial.draft);
  const [triedChoice, setTriedChoice] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState("Saves in this browser");
  const [saveFailed, setSaveFailed] = useState(false);
  useEffect(() => {
    if (createdScenarioId) return;
    if (!started.current && !url) return;
    started.current = true;
    try {
      const work: ScenarioCreationState = {
        requestId,
        section,
        furthest: steps[furthest],
        draft,
        url,
        details,
        score,
        credit,
      };
      localStorage.setItem(key, JSON.stringify(work));
      setSaveFailed(false);
      setSaveStatus("Saving…");
      // Write immediately so even a quick reload is safe. Announce once typing settles.
      const timer = setTimeout(
        () => setSaveStatus("Saved in this browser"),
        450,
      );
      return () => clearTimeout(timer);
    } catch {
      setSaveFailed(true);
    }
  }, [
    key,
    requestId,
    createdScenarioId,
    section,
    furthest,
    draft,
    url,
    details,
    score,
    credit,
  ]);
  const [source, setSource] = useState<
    ReturnType<typeof parseYouTubeSource> | undefined
  >(() => (initial.credit ? parseYouTubeSource(initial.url) : undefined));
  const [attempt, setAttempt] = useState(0);
  const verifiedId = verifiedCredit && source?.videoId;
  useEffect(() => {
    if (!verifiedId) return;
    const controller = new AbortController();
    void getVideoCredit(verifiedId, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setLookup(result);
      })
      .catch(() => {
        // Credit fields stay editable even when the lookup fails.
      });
    return () => controller.abort();
  }, [verifiedId]);

  async function submit() {
    if (pending || !source || !credit || draft.source.kind === "uploaded")
      return;
    const attribution = {
      title: "",
      uploader: "",
      publishedDate: "",
      ...credit,
    };
    const content = {
      ...draft,
      source: {
        ...draft.source,
        ...details,
        ...attribution,
        url: source.url,
        score:
          score.team && score.opponents
            ? `${score.team}-${score.opponents}`
            : "",
        round: roundNumber(score),
      },
    };
    const [issue] = validatePublishContent(content);
    if (issue) {
      setError(creationError(issue));
      return;
    }
    // A late metadata response must not change the payload on retry.
    setEdits(attribution);
    setPending(true);
    setError("");
    try {
      const { scenario } = await createCreatorScenario({ requestId, content });
      setCreatedScenarioId(scenario.id);
      try {
        clearCreation(key, requestId);
        setSaveFailed(false);
      } catch {
        setSaveFailed(true);
      }
      // Browser Back from edit or review can reuse the pre-creation dashboard.
      router.refresh();
    } catch (cause) {
      const conflict =
        cause instanceof ApiClientError &&
        cause.code === "IDEMPOTENCY_CONFLICT";
      setConflict(conflict);
      setError(
        conflict
          ? "The original draft is in Creator Studio. Your later changes are only in this browser. Return to Studio to compare or discard them."
          : cause instanceof ApiClientError
            ? cause.message
            : "Creation wasn’t confirmed. Try again with the same answers.",
      );
    } finally {
      setPending(false);
    }
  }

  const marking = section === "marks";
  const invalid = source === null;
  const sameRecording =
    !!credit &&
    !!source &&
    draft.source.kind !== "uploaded" &&
    draft.source.url === source.url;
  const canSkipTiming =
    hasConfirmedMarks(draft.media) && (!marking || timingReady);

  const header = (
    <header className={styles.header}>
      <button
        type="button"
        className={styles.back}
        disabled={pending}
        onClick={() => onBack(conflict)}
      >
        ← Back to Creator Studio
      </button>
      <div className={styles.heading}>
        <h1>New scenario</h1>
        <span
          aria-live="polite"
          data-saved={!saveFailed && saveStatus === "Saved in this browser"}
        >
          {!saveFailed && saveStatus}
        </span>
      </div>
    </header>
  );
  if (createdScenarioId)
    return (
      <section className={styles.success}>
        <h1 tabIndex={-1} ref={(node) => node?.focus()}>
          Private draft created
        </h1>
        <p role="status">
          {draft.title} is private until you publish it.
          {!creatorId && " Sample drafts stay in this browser."}
        </p>
        {saveFailed && (
          <p role="alert">This browser may still have a local copy.</p>
        )}
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.back}
            onClick={() => onBack(true)}
          >
            ← Back to Studio
          </button>
          <Link
            className="secondary-action"
            href={`/creator/scenarios/${createdScenarioId}`}
          >
            Edit draft
          </Link>
          <Link
            className="primary-action"
            href={`/creator/scenarios/${createdScenarioId}/review`}
          >
            Review scenario
          </Link>
        </div>
      </section>
    );
  return (
    <>
      {header}
      {saveFailed && (
        <p role="alert" className={styles.storageError}>
          This browser couldn’t save your latest changes. Keep editing here and
          leave this page open.
        </p>
      )}
      <nav aria-label="Scenario steps" className={styles.progress}>
        <p aria-live="polite">
          Step {position + 1} of {steps.length}
        </p>
        <ol>
          {steps.map((step, index) => {
            const current = step === section;
            const available =
              index <= furthest &&
              (step === "source" ||
                (sameRecording && (step === "marks" || canSkipTiming)));
            const completed = index < furthest && available && !current;
            return (
              <li key={step} data-completed={completed}>
                <button
                  type="button"
                  aria-current={current ? "step" : undefined}
                  aria-label={labels[step] + (completed ? ", completed" : "")}
                  disabled={pending || current || !available}
                  onClick={() => visit(step)}
                >
                  <span aria-hidden="true">{completed ? "✓" : index + 1}</span>
                  <strong>{labels[step]}</strong>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
      <fieldset
        className={`creator-section ${styles.fields}`}
        disabled={pending}
      >
        <legend>{sections[section]}</legend>
        {section === "basic" && (
          <>
            <BasicInformation
              details={details}
              value={{
                title: draft.title,
                topic: draft.topic,
                context: draft.context,
                author: draft.analysis.author,
              }}
              onChange={({ author, ...fields }) =>
                setDraft({
                  ...draft,
                  ...fields,
                  analysis: { ...draft.analysis, author },
                })
              }
            />
            <div className="creation-navigation">
              <button
                type="button"
                className="text-button"
                onClick={() => visit("marks")}
              >
                ← Back to Mark and review
              </button>
              <button
                type="button"
                className="primary-action"
                onClick={() => visit("decision")}
              >
                Next · Setup and Decision Point →
              </button>
            </div>
          </>
        )}
        {section === "decision" && source && (
          <>
            <SetupAndDecision
              selected={triedChoice}
              onSelect={setTriedChoice}
              videoId={source.videoId}
              content={draft}
              onChange={setDraft}
            />
            <div className="creation-navigation">
              <button
                type="button"
                className="text-button"
                onClick={() => visit("basic")}
              >
                ← Back to Basic information
              </button>
              <button
                type="button"
                className="primary-action"
                onClick={() => visit("result")}
              >
                Next · Continuation and Result →
              </button>
            </div>
          </>
        )}
        {section === "result" && source && (
          <>
            <ContinuationAndResult
              selected={triedChoice}
              onSelect={setTriedChoice}
              content={draft}
              onChange={(value) => {
                setDraft(value);
                if (!conflict) setError("");
              }}
              videoId={source.videoId}
              player={details.player}
            />
            {error && (
              <p role="alert" className="field-error">
                {error}
              </p>
            )}
            <div className="creation-navigation">
              <button
                type="button"
                className="text-button"
                onClick={() => visit("decision")}
              >
                ← Back to Setup and Decision Point
              </button>
              <button type="button" className="primary-action" onClick={submit}>
                {pending ? "Creating…" : "Create scenario"}
              </button>
            </div>
          </>
        )}
        {section === "source" && (
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              if (credit) return;
              setSource(parseYouTubeSource(url));
              setAttempt((n) => n + 1);
            }}
          >
            <div className="creator-field">
              <label htmlFor="scenario-url">YouTube URL</label>
              <input
                id="scenario-url"
                type="url"
                placeholder="https://youtu.be/…"
                autoFocus
                value={url}
                aria-invalid={invalid}
                aria-describedby={invalid ? "url-error" : undefined}
                onChange={(event) => {
                  setUrl(event.target.value);
                  setEdits({});
                  setLookup({});
                  setVerifiedCredit(null);
                  setSource(undefined);
                }}
              />
              {invalid && (
                <span role="alert" id="url-error" className="field-error">
                  invalid link. Paste the full YouTube watch or share link.
                </span>
              )}
            </div>
            {!credit && (
              <button type="submit" className="primary-action">
                Use this video
              </button>
            )}
          </form>
        )}
        {source && (
          <div hidden={!marking && section !== "source"}>
            <PlaybackCheck
              previouslyVerified={!!initial.credit && attempt === 0}
              marks={draft.media}
              onConfirm={(marks) =>
                setDraft({ ...draft, media: { ...draft.media, ...marks } })
              }
              onBack={() => visit("source")}
              onNext={() => visit("basic")}
              key={attempt}
              marking={marking}
              active={marking || section === "source"}
              onTimingReady={setTimingReady}
              videoId={source.videoId}
              onReady={setVerifiedCredit}
            />
          </div>
        )}
        {section === "source" && source && credit && (
          <SourceAndRound
            details={details}
            setDetails={setDetails}
            credit={credit}
            onEdit={(change) => setEdits({ ...edits, ...change })}
            score={score}
            setScore={setScore}
            onNext={() => {
              if (
                draft.source.kind !== "uploaded" &&
                draft.source.url !== source.url
              ) {
                const media = draft.media;
                if (
                  (media.startSeconds !== null ||
                    media.decisionSeconds !== null ||
                    media.endSeconds !== null) &&
                  !window.confirm(
                    "Replace the recording? This clears its timing marks and media descriptions.",
                  )
                )
                  return;
                setDraft({
                  ...draft,
                  source: { ...draft.source, url: source.url },
                  media: createEmptyDraft().media,
                });
              }
              visit("marks");
            }}
          />
        )}
      </fieldset>
    </>
  );
}

function playerCredit(player: YouTubePlayer, videoId: string) {
  // Some embeds already have credits. They aren't required for playback.
  try {
    const data = player.getVideoData?.();
    if (data && data.video_id === videoId)
      return parseVideoCredit({ title: data.title, uploader: data.author });
  } catch {
    return {};
  }
  return {};
}

function PlaybackCheck({
  previouslyVerified,
  marks,
  onConfirm,
  onNext,
  onBack,
  marking,
  active,
  onTimingReady,
  videoId,
  onReady,
}: {
  previouslyVerified: boolean;
  marks: Marks;
  onConfirm: (marks: Marks) => void;
  onNext: () => void;
  onBack: () => void;
  marking: boolean;
  active: boolean;
  onTimingReady: (ready: boolean) => void;
  videoId: string;
  onReady: (credit: Partial<VideoCredit>) => void;
}) {
  const [replay, setReplay] = useState<{
    mode: "setup" | "reveal";
    attempt: number;
  } | null>(null);
  useEffect(() => {
    if (!marking) setReplay(null);
  }, [marking]);
  const [playback, setPlayback] = useState<{
    target: YouTubePlayer;
    state: number;
  }>();
  useEffect(() => {
    if (!active && playback?.state === 1) playback.target.pauseVideo();
  }, [active, playback]);
  const host = useRef<HTMLDivElement>(null);
  const [feedback, setFeedback] = useState<{
    kind: "status" | "warning" | "error";
    message: string;
  }>({ kind: "status", message: "Checking playback…" });
  const [accepted, setAccepted] = useState(previouslyVerified);
  const failed = feedback.kind === "error";
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (failed) return;
    let disposed = false;
    let player: YouTubePlayer | undefined;
    let verified = false;
    let timeout: ReturnType<typeof setTimeout>;
    void loadYouTubeApi()
      .then((api) => {
        if (disposed || !host.current) return;
        const mount = document.createElement("div");
        host.current.replaceChildren(mount);
        timeout = setTimeout(() => {
          setFeedback({
            kind: "warning",
            message: "YouTube playback hasn’t started yet.",
          });
        }, 20000);
        player = new api.Player(mount, {
          videoId,
          width: "100%",
          height: "100%",
          playerVars: { playsinline: 1, origin: window.location.origin },
          events: {
            onReady({ target }) {
              if (disposed) return;
              target.getIframe().title = "YouTube source recording";
              // YouTube can enable captions automatically when playback starts silent.
              target.playVideo();
            },
            onStateChange({ target, data }) {
              if (disposed) return;
              if (verified || data === 1) setPlayback({ target, state: data });
              if (verified || data !== 1) return;
              clearTimeout(timeout);
              verified = true;
              setAccepted(true);
              target.pauseVideo();
              setFeedback({ kind: "status", message: "Video ready" });
              onReady(playerCredit(target, videoId));
            },
            onError({ data }) {
              if (!disposed) {
                setPlayback(undefined);
                setFeedback({
                  kind: "error",
                  message: describeYouTubeError(data),
                });
              }
            },
            onAutoplayBlocked() {
              if (disposed || verified) return;
              clearTimeout(timeout);
              setFeedback({
                kind: "status",
                message: "Press play in the YouTube player to check playback.",
              });
            },
          },
        });
      })
      .catch(() => {
        if (!disposed)
          setFeedback({
            kind: "error",
            message: "YouTube playback couldn’t start. Check your connection.",
          });
      });
    return () => {
      disposed = true;
      clearTimeout(timeout);
      player?.destroy();
    };
  }, [videoId, failed, onReady, retry]);

  function navigation(showNext: boolean) {
    return (
      <div className="creation-navigation">
        <button
          type="button"
          className="text-button"
          autoFocus
          onClick={onBack}
        >
          ← Back to Source and round
        </button>
        {showNext && playback && (
          <button
            type="button"
            className="primary-action"
            onClick={() => {
              playback.target.pauseVideo();
              onNext();
            }}
          >
            Next · Basic information →
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="scenario-source-preview">
      <div hidden={!!replay && !!playback}>
        {feedback.kind === "status" ? (
          <p role="status">{feedback.message}</p>
        ) : (
          <p role="alert" className="field-error">
            {feedback.message}{" "}
            {accepted ? (
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setRetry((n) => n + 1);
                  setPlayback(undefined);
                  setFeedback({
                    kind: "status",
                    message: "Checking playback…",
                  });
                }}
              >
                Retry source player
              </button>
            ) : (
              "Select “Use this video” to retry or change the link."
            )}
          </p>
        )}
        {!failed && <div className="youtube-viewport" ref={host} />}
      </div>
      {marking && playback && replay && hasConfirmedMarks(marks) && (
        <YouTubeScenarioPlayer
          setup={{
            kind: "youtube",
            videoId,
            startSeconds: marks.startSeconds,
            endSeconds: marks.decisionSeconds,
            alt: "Setup",
          }}
          reveal={{
            kind: "youtube",
            videoId,
            startSeconds: marks.decisionSeconds,
            endSeconds: marks.endSeconds,
            alt: "Continuation",
          }}
          mode={replay.mode}
          playbackKey={String(replay.attempt)}
          autoplay
        />
      )}
      {marking && !playback && navigation(false)}
      {marking && playback && (
        <MarkAndReview
          replaying={!!replay}
          onReplay={(mode) => {
            playback.target.pauseVideo();
            setReplay(
              mode ? { mode, attempt: (replay?.attempt ?? 0) + 1 } : null,
            );
          }}
          renderNavigation={navigation}
          onTimingReady={onTimingReady}
          playback={playback}
          marks={marks}
          onConfirm={onConfirm}
        />
      )}
    </div>
  );
}
