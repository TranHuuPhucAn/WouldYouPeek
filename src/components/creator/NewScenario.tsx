"use client";

import { useEffect, useRef, useState } from "react";
import { parseYouTubeSource } from "@/lib/creator/content";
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
  const invalid = source === null;

  return (
    <>
      <div className="creator-dashboard-intro">
        <h2>New scenario</h2>
        <button type="button" className="text-button" onClick={onBack}>
          ← Back to dashboard
        </button>
      </div>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setSource(parseYouTubeSource(url));
          setAttempt((n) => n + 1);
        }}
      >
        <fieldset className="creator-section">
          <legend>01 · Source and round</legend>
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
                setSource(undefined);
              }}
            />
            {invalid && (
              <span role="alert" id="url-error" className="field-error">
                invalid link. Paste the full YouTube watch or share link.
              </span>
            )}
          </div>
          <button type="submit" className="button button-primary">
            Use this video
          </button>
          {source && <PlaybackCheck key={attempt} videoId={source.videoId} />}
        </fieldset>
      </form>
    </>
  );
}

function PlaybackCheck({ videoId }: { videoId: string }) {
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
            },
            onError({ data }) {
              if (!disposed)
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
  }, [videoId, failed]);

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
