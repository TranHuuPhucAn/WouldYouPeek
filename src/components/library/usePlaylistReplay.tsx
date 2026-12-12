"use client";
import type { ReplacementConfirmation } from "@/contracts/session";
import { ReplacementDialog } from "@/components/sessions/ReplacementDialog";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { ReplayResult, ReplayConfirmation } from "@/contracts/library";
import styles from "./LibraryCard.module.css";

export function usePlaylistReplay(viewerId: string) {
  const router = useRouter();
  const [selected, setSelected] = useState<string>();
  const [result, setResult] = useState<ReplayResult>();
  const [pending, setPending] = useState(false);
  const running = useRef(false);
  const command = useRef<{
    playlistId: string;
    replacement?: ReplacementConfirmation;
    confirmation?: ReplayConfirmation;
    requestId: string;
  } | null>(null);

  async function startPlaylist(
    playlistId: string,
    confirmation?: ReplayConfirmation,
  ) {
    if (running.current) return;
    running.current = true;
    setPending(true);
    setSelected(playlistId);
    setResult(undefined);
    if (
      !command.current ||
      command.current.playlistId !== playlistId ||
      confirmation
    )
      command.current = {
        playlistId,
        confirmation,
        requestId: crypto.randomUUID(),
      };
    try {
      const { replayItem } = await import("@/app/library/replay-action");
      const response = await replayItem(
        viewerId,
        "playlist",
        playlistId,
        command.current.requestId,
        command.current.confirmation,
        ...(command.current.replacement
          ? ([command.current.replacement] as const)
          : []),
      );
      if (!("oldest" in response)) command.current = null;
      if ("sessionId" in response) router.push(`/play/${response.sessionId}`);
      else setResult(response);
    } catch {
      setResult({
        error: "Couldn’t confirm the replay. Select Replay again to retry.",
      });
    } finally {
      running.current = false;
      setPending(false);
    }
  }
  function actionFor(playlistId: string, savedRunId?: string) {
    const feedback =
      selected === playlistId &&
      (pending ? (
        <p role="status">Opening replay…</p>
      ) : (
        result &&
        ("oldest" in result ? (
          <ReplacementDialog
            session={result.oldest}
            onDismiss={() => {
              command.current = null;
              setResult(undefined);
            }}
            onContinue={(remember) => {
              if (!command.current) return;
              command.current.replacement = {
                replaceSessionId: result.oldest.id,
                rememberReplacement: remember,
              };
              void startPlaylist(playlistId);
            }}
          />
        ) : "active" in result ? (
          <>
            <p>
              {result.active.title} is in progress.{" "}
              {result.active.fullyAnswered
                ? "Every choice is saved. Finishing this session marks it complete in History."
                : "Ending it keeps your saved choices in History."}
            </p>
            <div className={styles.replayControls}>
              <Link href={`/play/${result.active.id}`}>
                Resume current session
              </Link>
              <button
                className="button button-primary"
                onClick={() =>
                  void startPlaylist(playlistId, {
                    id: result.active.id,
                    revision: result.active.revision,
                  })
                }
              >
                {result.active.fullyAnswered
                  ? "Finish session and replay"
                  : "End session and replay"}
              </button>
              <button
                className={styles.action}
                onClick={() => setResult(undefined)}
              >
                Cancel
              </button>
            </div>
          </>
        ) : (
          "error" in result && (
            <div>
              <p role="alert">{result.error}</p>
              {savedRunId && (
                <Link href={`/play/${savedRunId}`}>Review saved run</Link>
              )}
            </div>
          )
        ))
      ));
    return {
      kind: "replay" as const,
      pending,
      onReplay: () => void startPlaylist(playlistId),
      feedback,
    };
  }
  return { pending, actionFor };
}
