"use client";
import type { ReplacementConfirmation } from "@/contracts/session";
import { ReplayScenario } from "@/components/challenge/ReplayScenario";
import { ReplacementDialog } from "@/components/sessions/ReplacementDialog";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { replayItem } from "@/app/library/replay-action";
import type {
  ReplayCardItem,
  ReplayResult,
  ReplayConfirmation,
} from "@/contracts/library";
import { PlaylistCard } from "./PlaylistCard";
import { ScenarioCard } from "./ScenarioCard";
import styles from "./LibraryCard.module.css";

export function ReplayItems({
  items,
  viewerId,
}: {
  items: ReplayCardItem[];
  viewerId: string;
}) {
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
  return (
    <section className="player-library" aria-labelledby="replay-heading">
      <h2 id="replay-heading" className="library-filter-heading">
        Replay a Scenario
      </h2>
      <div className="library-grid">
        {items.map((item) => {
          if (item.kind === "scenario")
            return (
              <ScenarioCard
                key={`scenario:${item.scenario.id}`}
                scenario={item.scenario}
                sharedCard
                navigationPending={pending}
              >
                {item.active && (
                  <ReplayScenario
                    key={item.active.revision}
                    sessionId={item.active.id}
                    scenarioId={item.scenario.id}
                    viewerId={viewerId}
                    revision={item.active.revision}
                    disabled={pending}
                  />
                )}
              </ScenarioCard>
            );
          const { playlist } = item;
          const feedback =
            selected === playlist.id &&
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
                    void startPlaylist(playlist.id);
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
                        void startPlaylist(playlist.id, {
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
                "error" in result && <p role="alert">{result.error}</p>
              ))
            ));
          return (
            <PlaylistCard
              key={`playlist:${playlist.id}`}
              playlist={playlist}
              headingLevel={3}
              libraryAction={{
                kind: "replay",
                pending,
                onReplay: () => void startPlaylist(playlist.id),
                feedback,
              }}
            />
          );
        })}
      </div>
    </section>
  );
}
