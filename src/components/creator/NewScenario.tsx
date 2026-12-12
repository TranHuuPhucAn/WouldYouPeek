"use client";

import { useEffect, useRef, useState } from "react";
import {
  parseVideoCredit,
  parseYouTubeSource,
  type VideoCredit,
} from "@/lib/creator/content";
import { SourceAndRound } from "./SourceAndRound";
import {
  describeYouTubeError,
  loadYouTubeApi,
  type YouTubePlayer,
} from "@/lib/video/youtube-api";

export function NewScenario({ onBack }: { onBack: () => void }) {
  const [url, setUrl] = useState("");
  const [source, setSource] = useState<
    ReturnType<typeof parseYouTubeSource> | undefined
  >();
  const [attempt, setAttempt] = useState(0);
  const [verifiedPlayerCredit, setVerifiedPlayerCredit] =
    useState<Partial<VideoCredit> | null>(null);
  const [marking, setMarking] = useState(false);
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
        <legend>
          {marking ? "02 · Mark and review" : "01 · Source and round"}
        </legend>
        {!marking && (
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
          <PlaybackCheck
            key={attempt}
            videoId={source.videoId}
            onReady={setVerifiedPlayerCredit}
          />
        )}
        {source && verifiedPlayerCredit && (
          <SourceAndRound
            videoId={source.videoId}
            playerCredit={verifiedPlayerCredit}
            marking={marking}
            onNavigate={setMarking}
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
  videoId,
  onReady,
}: {
  videoId: string;
  onReady: (credit: Partial<VideoCredit>) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [feedback, setFeedback] = useState<{
    kind: "status" | "warning" | "error";
    message: string;
  }>({ kind: "status", message: "Checking playback…" });
  const failed = feedback.kind === "error";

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
              if (disposed || verified || data !== 1) return;
              clearTimeout(timeout);
              verified = true;
              target.pauseVideo();
              setFeedback({ kind: "status", message: "Video ready" });
              onReady(playerCredit(target, videoId));
            },
            onError({ data }) {
              if (!disposed && !verified)
                setFeedback({
                  kind: "error",
                  message: describeYouTubeError(data),
                });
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
  }, [videoId, failed, onReady]);

  return (
    <div className="scenario-source-preview">
      {feedback.kind === "status" ? (
        <p role="status">{feedback.message}</p>
      ) : (
        <p role="alert" className="field-error">
          {feedback.message} Select “Use this video” to retry or change the
          link.
        </p>
      )}
      {!failed && <div className="youtube-viewport" ref={host} />}
    </div>
  );
}
