"use client";

import type { CreatorDraftContent } from "@/contracts/creator";
import { useEffect, useRef, useState } from "react";
import {
  createEmptyDraft,
  parseVideoCredit,
  parseYouTubeSource,
  type VideoCredit,
} from "@/lib/creator/content";
import { hasConfirmedMarks, MarkAndReview, type Marks } from "./MarkAndReview";
import { YouTubeScenarioPlayer } from "../challenge/YouTubeScenarioPlayer";
import { BasicInformation, type BasicInfo } from "./BasicInformation";
import { SourceAndRound, type RoundDetails } from "./SourceAndRound";
import {
  describeYouTubeError,
  loadYouTubeApi,
  type YouTubePlayer,
} from "@/lib/video/youtube-api";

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

export type CreationSection = keyof typeof sections;

export function NewScenario({ onBack }: { onBack: () => void }) {
  const [details, setDetails] = useState<RoundDetails>({
    player: "",
    agent: "",
    map: "",
    matchType: null,
    side: null,
  });
  const [basic, setBasic] = useState<BasicInfo>({
    title: "",
    topic: "",
    context: "",
    author: "creator",
  });
  const [draft, setDraft] = useState<CreatorDraftContent>(() => ({
    ...createEmptyDraft(),
    options: [emptyChoice(), emptyChoice()],
  }));
  const [url, setUrl] = useState("");
  const [source, setSource] = useState<
    ReturnType<typeof parseYouTubeSource> | undefined
  >();
  const [attempt, setAttempt] = useState(0);
  const [verifiedPlayerCredit, setVerifiedPlayerCredit] =
    useState<Partial<VideoCredit> | null>(null);
  const [section, setSection] = useState<CreationSection>("source");
  const marking = section === "marks";
  const invalid = source === null;

  return (
    <>
      <div className="creator-dashboard-intro">
        <h2>New scenario</h2>
        <button type="button" className="text-button" onClick={onBack}>
          ← Back to dashboard
        </button>
      </div>
      <fieldset className="creator-section">
        <legend>{sections[section]}</legend>
        {section === "basic" && (
          <>
            <BasicInformation
              details={details}
              value={basic}
              onChange={setBasic}
            />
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
              onClick={() => {
                setDraft({
                  ...draft,
                  context: basic.context,
                  analysis: { ...draft.analysis, author: basic.author },
                });
                setSection("decision");
              }}
            >
              Next · Setup and Decision Point →
            </button>
          </>
        )}
        {section === "decision" && source && (
          <>
            <SetupAndDecision
              videoId={source.videoId}
              content={draft}
              onChange={setDraft}
            />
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
            <button
              type="button"
              className="text-button"
              onClick={() => setSection("decision")}
            >
              ← Back to Setup and Decision Point
            </button>
          </>
        )}
        {section === "source" && (
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              if (verifiedPlayerCredit) return;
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
                  setVerifiedPlayerCredit(null);
                  setSource(undefined);
                }}
              />
              {invalid && (
                <span role="alert" id="url-error" className="field-error">
                  invalid link. Paste the full YouTube watch or share link.
                </span>
              )}
            </div>
            {!verifiedPlayerCredit && (
              <button type="submit" className="button button-primary">
                Use this video
              </button>
            )}
          </form>
        )}
        {source && (
          <div hidden={!marking && section !== "source"}>
            <PlaybackCheck
              marks={draft.media}
              onConfirm={(marks) =>
                setDraft({ ...draft, media: { ...draft.media, ...marks } })
              }
              onNext={() => setSection("basic")}
              key={attempt}
              marking={marking}
              videoId={source.videoId}
              onReady={setVerifiedPlayerCredit}
            />
          </div>
        )}
        {source && verifiedPlayerCredit && (
          <SourceAndRound
            details={details}
            setDetails={setDetails}
            videoId={source.videoId}
            playerCredit={verifiedPlayerCredit}
            section={section}
            onNavigate={(next) => {
              if (
                next === "marks" &&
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
              setSection(next);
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
  marks,
  onConfirm,
  onNext,
  marking,
  videoId,
  onReady,
}: {
  marks: Marks;
  onConfirm: (marks: Marks) => void;
  onNext: () => void;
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
  const [accepted, setAccepted] = useState(false);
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
              target.mute?.();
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
      {marking && playback && (
        <MarkAndReview
          replaying={!!replay}
          onReplay={(mode) => {
            playback.target.pauseVideo();
            setReplay(
              mode ? { mode, attempt: (replay?.attempt ?? 0) + 1 } : null,
            );
          }}
          onNext={() => {
            playback.target.pauseVideo();
            onNext();
          }}
          playback={playback}
          marks={marks}
          onConfirm={onConfirm}
        />
      )}
    </div>
  );
}
