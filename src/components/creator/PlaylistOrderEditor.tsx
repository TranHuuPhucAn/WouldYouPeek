"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import type {
  CreatorPlaylistItem,
  PlaylistSelection,
} from "@/contracts/playlist";
import { PLAYLIST_LIMITS } from "@/lib/playlists/content";
import { movePlaylistItem, removePlaylistItem } from "@/lib/playlists/ordering";
import styles from "./PlaylistEditor.module.css";
import { Toast } from "@/components/Toast";
export type PlaylistOrderItem = CreatorPlaylistItem & {
  previousTitle?: string;
  savedVersion?: string;
};

function itemTitle(item: PlaylistOrderItem) {
  if (item.preview) return item.preview.title;
  if (item.issues.length) return "Unavailable scenario";
  return item.previousTitle ?? "Scenario details load after saving";
}

export function PlaylistOrderEditor({
  items,
  onChange,
  disabled = false,
}: {
  items: PlaylistOrderItem[];
  onChange: (items: PlaylistSelection[]) => void;
  disabled?: boolean;
}) {
  const [notice, setNotice] = useState<string | { updatedId: string }>(""),
    focusId = useRef<string | null>(null),
    rows = useRef(new Map<string, HTMLHeadingElement>());
  function announcement() {
    if (typeof notice === "string") return notice;
    const row = items.find(
      (item) => item.selection.scenarioId === notice.updatedId,
    );
    // An earlier save may finish while this selection is still unsaved.
    if (!row || row.savedVersion === row.selection.scenarioVersion) return "";
    return `Selected ${row.selection.scenarioVersion} for position ${row.position + 1}. Save the draft to keep this change.`;
  }
  const selections = items.map((item) => item.selection);
  const [drag, setDrag] = useState<{
    pointer: number;
    id: string;
    target: number;
  } | null>(null);
  const source = items.findIndex(
    (item) => item.selection.scenarioId === drag?.id,
  );
  useEffect(() => {
    if (!drag) return;
    const controller = new AbortController();
    const { signal } = controller;
    const cancel = () => setDrag(null);
    // Keep distant rows reachable while dragging past the visible sequence.
    let scroll = 0;
    function advance() {
      window.scrollBy({ top: scroll, behavior: "instant" });
      frame = requestAnimationFrame(advance);
    }
    let frame = 0;
    window.addEventListener(
      "pointermove",
      (event) => {
        if (event.pointerId !== drag.pointer) return;
        const style = getComputedStyle(document.documentElement);
        const top = parseFloat(style.scrollPaddingTop) || 0;
        const bottom =
          innerHeight - (parseFloat(style.scrollPaddingBottom) || 0);
        scroll =
          event.clientY < top + 32 ? -8 : event.clientY > bottom - 32 ? 8 : 0;
        if (!scroll) {
          cancelAnimationFrame(frame);
          frame = 0;
        } else if (!frame) frame = requestAnimationFrame(advance);
      },
      { signal },
    );
    window.addEventListener("pointerup", cancel, { signal });
    window.addEventListener("pointercancel", cancel, { signal });
    window.addEventListener("blur", cancel, { signal });
    window.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Escape") cancel();
      },
      { signal },
    );
    return () => {
      cancelAnimationFrame(frame);
      controller.abort();
    };
  }, [drag?.pointer]);
  function move(from: number, to: number) {
    if (disabled || from === to || !items[from] || !items[to]) return;
    const item = items[from],
      id = item.selection.scenarioId;
    focusId.current = id;
    setNotice(`${itemTitle(item)} moved to position ${to + 1}.`);
    onChange(movePlaylistItem(selections, id, to - from));
  }
  const [removed, setRemoved] = useState<CreatorPlaylistItem | null>(null);
  const undo = useRef<HTMLButtonElement>(null);
  const canUndo =
    removed &&
    items.length < PLAYLIST_LIMITS.items &&
    !items.some(
      (item) => item.selection.scenarioId === removed.selection.scenarioId,
    );
  useEffect(() => {
    if (removed && !canUndo) setRemoved(null);
  }, [removed, canUndo]);
  useLayoutEffect(() => {
    if (focusId.current) {
      if (focusId.current === "undo")
        undo.current?.focus({ preventScroll: true });
      else if (focusId.current === "picker")
        document
          .getElementById(
            window.matchMedia?.("(max-width: 850px)").matches
              ? "open-picker"
              : "playlist-scenario-search",
          )
          ?.focus();
      else rows.current.get(focusId.current)?.focus();
      focusId.current = null;
    }
  }, [items]);
  return (
    <section
      id="playlist-order"
      tabIndex={-1}
      className="playlist-order-editor"
    >
      <h2>
        Playlist order <span className="quiet-note">{items.length}/20</span>
      </h2>
      <p className="sr-only" role="status" aria-live="polite">
        {announcement()}
      </p>
      {canUndo && (
        <Toast
          key={removed.selection.scenarioId}
          message={`Removed from position ${removed.position + 1}`}
          onDismiss={() => {
            setRemoved(null);
            setNotice("");
          }}
          returnFocus={() => document.getElementById("playlist-order")?.focus()}
        >
          <button
            ref={undo}
            type="button"
            className="secondary-action"
            disabled={disabled}
            onClick={() => {
              selections.splice(removed.position, 0, removed.selection);
              focusId.current = removed.selection.scenarioId;
              setNotice(`Restored to position ${removed.position + 1}.`);
              setRemoved(null);
              onChange(selections);
            }}
          >
            Undo
          </button>
        </Toast>
      )}
      {!items.length && (
        <p className="creator-empty">
          Add published scenarios to begin your sequence.
        </p>
      )}
      <ol
        aria-label="Playlist order"
        className="playlist-order-list"
        data-dragging={!!drag}
      >
        {items.map((item, index) => {
          const id = item.selection.scenarioId,
            title = itemTitle(item),
            latest = item.currentVersion,
            updated = latest && latest !== item.selection.scenarioVersion;
          return (
            <li
              id={`playlist-item-${index}`}
              tabIndex={-1}
              className="playlist-item"
              key={id}
              data-insert={
                drag?.target === index && source !== index
                  ? index < source
                    ? "before"
                    : "after"
                  : undefined
              }
              data-moving={source === index}
              onPointerEnter={(event) => {
                if (drag && drag.pointer === event.pointerId)
                  setDrag({ ...drag, target: index });
              }}
              onPointerMove={(event) => {
                if (!drag || drag.pointer !== event.pointerId) return;
                if (drag.target !== index) setDrag({ ...drag, target: index });
              }}
              onPointerUp={(event) => {
                if (drag?.pointer === event.pointerId) move(source, index);
              }}
            >
              <div className={styles.position}>
                <span className="playlist-position">
                  {String(index + 1).padStart(2, "0")}
                </span>
                {!disabled && items.length > 1 && (
                  <span
                    className={styles.grip}
                    aria-hidden="true"
                    title={`Drag ${title} to reorder`}
                    onPointerDown={(event) => {
                      if (event.button !== 0 || drag) return;
                      event.preventDefault();
                      // Touch captures the handle by default. Let the other rows receive the drop.
                      event.currentTarget.releasePointerCapture?.(
                        event.pointerId,
                      );
                      setDrag({ pointer: event.pointerId, id, target: index });
                    }}
                  >
                    ⠿
                  </span>
                )}
              </div>
              <div className="playlist-item-content">
                <h3
                  tabIndex={-1}
                  ref={(element) => {
                    if (element) rows.current.set(id, element);
                    else rows.current.delete(id);
                  }}
                >
                  {title}
                </h3>
                {!item.preview && item.previousTitle && !item.issues.length && (
                  <p>Previous title shown. Save to load the updated details.</p>
                )}
                {item.preview && (
                  <p>
                    {item.preview.player.displayName} · {item.preview.map} ·{" "}
                    {item.preview.topic} ·{" "}
                    {item.preview.sourceKind === "youtube"
                      ? "YouTube"
                      : "Uploaded recording"}
                  </p>
                )}
                <p className="quiet-note">
                  Selected version {item.selection.scenarioVersion}
                  {updated && <> · Latest version {latest}</>}
                </p>
                <details className={styles.identifiers}>
                  <summary>Version identifiers</summary>
                  <p>
                    Scenario <code>{id}</code>
                  </p>
                  <p>
                    Selected <code>{item.selection.scenarioVersion}</code>
                  </p>
                  {updated && (
                    <p>
                      Latest <code>{latest}</code>
                    </p>
                  )}
                </details>
                {(item.preview ||
                  latest ||
                  !item.issues.some(
                    (issue) => issue.code === "INVALID_SELECTION",
                  )) && (
                  <Link href={`/creator/scenarios/${id}`}>
                    Open current scenario draft
                  </Link>
                )}
                {item.issues.map((issue, i) => (
                  <p className={styles.unavailable} key={i}>
                    <strong>Unavailable.</strong> {issue.message}
                  </p>
                ))}
                {updated && (
                  <p className={styles.update}>
                    A newer version is available. Your selection stays pinned
                    until you update.{" "}
                    <button
                      type="button"
                      disabled={disabled}
                      className="text-button"
                      onClick={() => {
                        focusId.current = id;
                        selections[index] = {
                          ...item.selection,
                          scenarioVersion: latest,
                        };
                        setNotice({ updatedId: id });
                        onChange(selections);
                      }}
                    >
                      Update to latest
                    </button>
                  </p>
                )}
                <div className="playlist-order-controls">
                  <button
                    type="button"
                    disabled={disabled || index === 0}
                    className="text-button"
                    aria-label={`Move ${title} up`}
                    onClick={() => move(index, index - 1)}
                  >
                    ↑ Move up
                  </button>
                  <button
                    type="button"
                    disabled={disabled || index === items.length - 1}
                    className="text-button"
                    aria-label={`Move ${title} down`}
                    onClick={() => move(index, index + 1)}
                  >
                    ↓ Move down
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    className={`text-button ${styles.remove}`}
                    aria-label={`Remove ${title}`}
                    onClick={(event) => {
                      focusId.current =
                        event.detail === 0
                          ? "undo"
                          : (items[index + 1]?.selection.scenarioId ??
                            items[index - 1]?.selection.scenarioId ??
                            "picker");
                      setRemoved(item);
                      setNotice(`${title} removed. Undo is available.`);
                      onChange(removePlaylistItem(selections, id));
                    }}
                  >
                    Remove
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
