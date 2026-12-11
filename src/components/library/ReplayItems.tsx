"use client";
import type { ReplacementConfirmation } from "@/contracts/session";
import { ReplayScenario } from "@/components/challenge/ReplayScenario";
import { ReplacementDialog } from "@/components/sessions/ReplacementDialog";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { replayItem } from "@/app/library/replay-action";
import type {
  ReplayItem,
  ReplayResult,
  ReplayConfirmation,
} from "@/contracts/library";

function itemKey(item: ReplayItem) {
  return `${item.kind}:${item.id}`;
}

export function ReplayItems({
  items,
  viewerId,
}: {
  items: ReplayItem[];
  viewerId: string;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<string>();
  const [result, setResult] = useState<ReplayResult>();
  const [pending, setPending] = useState(false);
  const running = useRef(false);
  const command = useRef<{
    key: string;
    replacement?: ReplacementConfirmation;
    confirmation?: ReplayConfirmation;
    requestId: string;
  } | null>(null);

  async function startPlaylist(
    item: ReplayItem,
    confirmation?: ReplayConfirmation,
  ) {
    if (running.current) return;
    running.current = true;
    setPending(true);
    const key = itemKey(item);
    setSelected(key);
    setResult(undefined);
    if (!command.current || command.current.key !== key || confirmation)
      command.current = {
        key,
        confirmation,
        requestId: crypto.randomUUID(),
      };
    try {
      const response = await replayItem(
        viewerId,
        "playlist",
        item.id,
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
      {items.map((item) => (
        <article className="surface-card" key={itemKey(item)}>
          <span className="eyebrow">
            {item.kind === "playlist" ? "Playlist" : "Scenario"}
          </span>
          {item.kind === "scenario" && item.active ? (
            <>
              <h3>{item.title}</h3>
              <Link href={`/library/${item.id}`}>Resume {item.title}</Link>
              <ReplayScenario
                key={item.active.revision}
                sessionId={item.active.id}
                scenarioId={item.id}
                viewerId={viewerId}
                revision={item.active.revision}
                disabled={pending}
              />
            </>
          ) : item.kind === "scenario" ? (
            <Link
              className="button button-secondary"
              href={`/library/${item.id}`}
              aria-disabled={pending}
              onNavigate={(event) => {
                if (pending) event.preventDefault();
              }}
            >
              Replay {item.title}
            </Link>
          ) : (
            <button
              className="button button-secondary"
              disabled={pending}
              onClick={() => void startPlaylist(item)}
            >
              Replay {item.title}
            </button>
          )}
          {selected === itemKey(item) &&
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
                    void startPlaylist(item);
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
                  <div className="card-actions">
                    <Link href={`/play/${result.active.id}`}>
                      Resume current session
                    </Link>
                    <button
                      className="button button-primary"
                      onClick={() =>
                        void startPlaylist(item, {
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
                      className="text-button"
                      onClick={() => setResult(undefined)}
                    >
                      Cancel
                    </button>
                  </div>
                </>
              ) : (
                "error" in result && <p role="alert">{result.error}</p>
              ))
            ))}
        </article>
      ))}
    </section>
  );
}
