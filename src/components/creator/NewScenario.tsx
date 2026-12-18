"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { isUuid } from "@/lib/validation";
import { ApiClientError } from "@/lib/client/api-response";
import type { CreatorDraftContent } from "@/contracts/creator";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  createEmptyDraft,
  validatePublishContent,
  isRecoverableDraft,
  parseVideoCredit,
  parseYouTubeSource,
  type VideoCredit,
} from "@/lib/creator/content";
import { hasConfirmedMarks, MarkAndReview, type Marks } from "./MarkAndReview";
import { YouTubeScenarioPlayer } from "../challenge/YouTubeScenarioPlayer";
import { BasicInformation } from "./BasicInformation";
import {
  SourceAndRound,
  roundNumber,
  type CurrentScore,
  type RoundDetails,
} from "./SourceAndRound";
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

const sections = {
  source: "01 · Source and round",
  marks: "02 · Mark and review",
  basic: "03 · Basic information",
  result: "05 · Continuation and Result",
  decision: "04 · Setup and Decision Point",
};

type CreationSection = keyof typeof sections;

type ScenarioCreationState = {
  requestId?: string;
  section: CreationSection;
  draft: CreatorDraftContent;
  url: string;
  details: RoundDetails;
  score: CurrentScore;
  credit: Partial<VideoCredit> | null;
};

function recoverCreation(key: string | undefined): ScenarioCreationState {
  try {
    const saved = key && localStorage.getItem(key);
    if (saved) {
      const work: ScenarioCreationState = JSON.parse(saved);
      if (
        Object.hasOwn(sections, work.section) &&
        (work.section === "source" || work.credit) &&
        isRecoverableDraft(work.draft) &&
        work.draft.options.length >= 2 &&
        typeof work.url === "string" &&
        typeof work.score.team === "string" &&
        typeof work.score.opponents === "string" &&
        [
          work.details.player,
          work.details.agent,
          work.details.map,
          ...Object.values(work.credit ?? {}),
        ].every((value) => typeof value === "string") &&
        (work.credit === null || parseYouTubeSource(work.url))
      )
        return work;
    }
  } catch {
    // Storage may be unavailable or contain unreadable data.
  }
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
  const key = creatorId && `wyp:creation:v1:${creatorId}`;
  const [initial] = useState(() => recoverCreation(key));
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
  const [draft, setDraft] = useState(initial.draft);
  const [saveFailed, setSaveFailed] = useState(false);
  useEffect(() => {
    if (!key || createdScenarioId) return;
    try {
      const work: ScenarioCreationState = {
        requestId,
        section,
        draft,
        url,
        details,
        score,
        credit,
      };
      localStorage.setItem(key, JSON.stringify(work));
      setSaveFailed(false);
    } catch {
      setSaveFailed(true);
    }
  }, [
    key,
    requestId,
    createdScenarioId,
    section,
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

  function clearRecovery() {
    if (!key) return true;
    try {
      const saved = localStorage.getItem(key);
      if (saved && JSON.parse(saved).requestId === requestId)
        localStorage.removeItem(key);
      return true;
    } catch {
      setSaveFailed(true);
      return false;
    }
  }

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
      const field = issue.path
        .replace(
          /^options\.(\d+)\./,
          (_, index) => `Choice ${Number(index) + 1} `,
        )
        .replaceAll(".", " ")
        .replace(/([A-Z])/g, " $1")
        .trim();
      setError(
        `${field.charAt(0).toUpperCase() + field.slice(1)} — ${issue.message}`,
      );
      return;
    }
    // A late metadata response must not change the payload on retry.
    setEdits(attribution);
    setPending(true);
    setError("");
    try {
      const { scenario } = await createCreatorScenario({ requestId, content });
      setCreatedScenarioId(scenario.id);
      clearRecovery();
      // Browser Back from edit or review can reuse the pre-creation dashboard.
      router.refresh();
    } catch (cause) {
      const conflict =
        cause instanceof ApiClientError &&
        cause.code === "IDEMPOTENCY_CONFLICT";
      setConflict(conflict);
      setError(
        conflict
          ? "The original draft is on your dashboard. These later changes are only in this browser."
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

  const header = (
    <div className="creator-dashboard-intro">
      <h2>New scenario</h2>
      <button
        type="button"
        className="text-button"
        disabled={pending}
        onClick={() => onBack(!!createdScenarioId || conflict)}
      >
        ← Back to dashboard
      </button>
    </div>
  );
  if (createdScenarioId)
    return (
      <>
        {header}
        <section className="surface-card">
          <h3 role="status">Private draft created</h3>
          <p>Only you can see this scenario until you publish it.</p>
          {saveFailed && (
            <p role="alert">This browser may still have a local copy.</p>
          )}
          <div className="creator-save-actions">
            <Link
              className="button button-secondary"
              href={`/creator/scenarios/${createdScenarioId}`}
            >
              Edit draft
            </Link>
            <Link
              className="button button-primary"
              href={`/creator/scenarios/${createdScenarioId}/review`}
            >
              Review scenario
            </Link>
          </div>
        </section>
      </>
    );
  return (
    <>
      {header}
      {saveFailed && (
        <p role="alert">
          This browser couldn’t save your latest changes. Keep this page open.
        </p>
      )}
      <fieldset className="creator-section" disabled={pending}>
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
                onClick={() => setSection("marks")}
              >
                ← Back to Mark and review
              </button>
              <button
                type="button"
                className="button button-primary"
                onClick={() => setSection("decision")}
              >
                Next · Setup and Decision Point →
              </button>
            </div>
          </>
        )}
        {section === "decision" && source && (
          <>
            <SetupAndDecision
              videoId={source.videoId}
              content={draft}
              onChange={setDraft}
            />
            <div className="creation-navigation">
              <button
                type="button"
                className="text-button"
                onClick={() => setSection("basic")}
              >
                ← Back to Basic information
              </button>
              <button
                type="button"
                className="button button-primary"
                onClick={() => setSection("result")}
              >
                Next · Continuation and Result →
              </button>
            </div>
          </>
        )}
        {section === "result" && source && (
          <>
            <ContinuationAndResult
              content={draft}
              onChange={setDraft}
              videoId={source.videoId}
              player={details.player}
            />
            {error && (
              <p role="alert" className="field-error">
                {error}
              </p>
            )}
            {conflict && (
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  if (clearRecovery()) onBack(true);
                }}
              >
                Discard local changes and return to dashboard
              </button>
            )}
            <div className="creation-navigation">
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setError("");
                  setSection("decision");
                }}
              >
                ← Back to Setup and Decision Point
              </button>
              <button
                type="button"
                className="button button-primary"
                onClick={submit}
              >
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
              <button type="submit" className="button button-primary">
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
              onBack={() => setSection("source")}
              onNext={() => setSection("basic")}
              key={attempt}
              marking={marking}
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
              setSection("marks");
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
  videoId,
  onReady,
}: {
  previouslyVerified: boolean;
  marks: Marks;
  onConfirm: (marks: Marks) => void;
  onNext: () => void;
  onBack: () => void;
  marking: boolean;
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
            className="button button-primary"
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
          playback={playback}
          marks={marks}
          onConfirm={onConfirm}
        />
      )}
    </div>
  );
}
