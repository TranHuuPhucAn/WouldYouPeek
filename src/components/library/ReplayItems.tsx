"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { replayItem } from "@/app/library/replay-action";
import type {
  ReplayItem,
  ReplayResult,
  ReplayConfirmation,
} from "@/contracts/library";

export function ReplayItems({
  items,
  viewerId,
}: {
  items: ReplayItem[];
  viewerId: string;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<ReplayItem>();
  const [result, setResult] = useState<ReplayResult>();
  const [pending, setPending] = useState(false);
  const running = useRef(false);
  const command = useRef<{
    item: ReplayItem;
    confirmation?: ReplayConfirmation;
    requestId: string;
  } | null>(null);

  async function start(item: ReplayItem, confirmation?: ReplayConfirmation) {
    if (running.current) return;
    running.current = true;
    setPending(true);
    setSelected(item);
    setResult(undefined);
    if (
      !command.current ||
      command.current.item.kind !== item.kind ||
      command.current.item.id !== item.id ||
      confirmation
    )
      command.current = {
        item,
        confirmation,
        requestId: crypto.randomUUID(),
      };
    try {
      const response = await replayItem(
        viewerId,
        item.kind,
        item.id,
        command.current.requestId,
        command.current.confirmation,
      );
      command.current = null;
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
        <article className="surface-card" key={`${item.kind}:${item.id}`}>
          <span className="eyebrow">
            {item.kind === "playlist" ? "Playlist" : "Scenario"}
          </span>
          <button
            className="button button-secondary"
            disabled={pending}
            onClick={() => void start(item)}
          >
            Replay {item.title}
          </button>
          {selected?.kind === item.kind &&
            selected.id === item.id &&
            (pending ? (
              <p role="status">Opening replay…</p>
            ) : (
              result &&
              ("active" in result ? (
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
                        void start(item, {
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
