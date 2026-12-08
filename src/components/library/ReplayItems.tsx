"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  queueSetupPlayback,
  scenarioEntryPath,
} from "@/lib/session/scenario-entry";
import { replayItem } from "@/app/library/replay-action";
import type {
  ReplayItem,
  ReplayResult,
  ReplayConfirmation,
} from "@/contracts/library";

function itemKey(item: ReplayItem) {
  return `${item.kind}:${item.id}`;
}

function useReplayStart(viewerId: string) {
  const router = useRouter();
  const [selected, setSelected] = useState<string>();
  const [result, setResult] = useState<ReplayResult>();
  const [pending, setPending] = useState(false);
  const running = useRef(false);
  const current = useRef(true);
  useEffect(() => {
    current.current = true;
    return () => {
      current.current = false;
    };
  }, [viewerId]);
  const command = useRef<{
    key: string;
    confirmation?: ReplayConfirmation;
    requestId: string;
  } | null>(null);

  async function start(item: ReplayItem, confirmation?: ReplayConfirmation) {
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
        item.kind,
        item.id,
        command.current.requestId,
        command.current.confirmation,
      );
      if (!current.current) return;
      command.current = null;
      if ("sessionId" in response) {
        if (item.kind === "scenario")
          queueSetupPlayback(viewerId, response.sessionId);
        router.push(`/play/${response.sessionId}`);
      } else setResult(response);
    } catch {
      setResult({
        error: "Couldn’t confirm the replay. Select Replay again to retry.",
      });
    } finally {
      running.current = false;
      setPending(false);
    }
  }
  return {
    selected,
    result,
    pending,
    start,
    cancel: () => setResult(undefined),
  };
}

function ReplayActions({
  item,
  control,
  inPlayer = false,
}: {
  item: ReplayItem;
  control: ReturnType<typeof useReplayStart>;
  inPlayer?: boolean;
}) {
  const { selected, result, pending, start, cancel } = control;
  return (
    <>
      <button
        className={
          inPlayer ? "button button-primary" : "button button-secondary"
        }
        disabled={pending}
        onClick={() => void start(item)}
      >
        {inPlayer ? "Start Scenario" : `Replay ${item.title}`}
      </button>
      {selected === itemKey(item) &&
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
                <button className="text-button" onClick={cancel}>
                  Cancel
                </button>
              </div>
            </>
          ) : (
            "error" in result && <p role="alert">{result.error}</p>
          ))
        ))}
    </>
  );
}

export function ScenarioReplayStart({
  id,
  title,
  viewerId,
}: {
  id: string;
  title: string;
  viewerId: string;
}) {
  const control = useReplayStart(viewerId);
  return (
    <section className="scenario-entry-actions">
      <ReplayActions
        item={{ id, kind: "scenario", title }}
        control={control}
        inPlayer
      />
    </section>
  );
}

export function ReplayItems({
  items,
  viewerId,
}: {
  items: ReplayItem[];
  viewerId: string;
}) {
  const control = useReplayStart(viewerId);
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
          {item.kind === "scenario" ? (
            <Link
              className="button button-secondary"
              href={scenarioEntryPath(item.id, true)}
            >
              Replay {item.title}
            </Link>
          ) : (
            <ReplayActions item={item} control={control} />
          )}
        </article>
      ))}
    </section>
  );
}
