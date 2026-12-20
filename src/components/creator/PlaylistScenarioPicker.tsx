"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import type {
  CreatorPlaylistScenarioList,
  PlaylistItemPreview,
  PlaylistSelection,
} from "@/contracts/playlist";
import { listPlaylistScenarioCandidates } from "@/lib/client/creator-playlist-api";
import { ApiClientError } from "@/lib/client/api-response";
import { invalidateAccountView } from "@/components/auth/AuthStateSync";
import { PLAYLIST_LIMITS } from "@/lib/playlists/content";
import styles from "./PlaylistEditor.module.css";

export function PlaylistScenarioPicker({
  initial,
  selected,
  onAdd,
  disabled = false,
}: {
  initial: CreatorPlaylistScenarioList;
  selected: PlaylistSelection[];
  onAdd: (item: PlaylistItemPreview) => void;
  disabled?: boolean;
}) {
  const [list, setList] = useState(initial),
    [query, setQuery] = useState(""),
    [applied, setApplied] = useState(""),
    [open, setOpen] = useState(false),
    [pending, setPending] = useState(false),
    [error, setError] = useState(false),
    [invalid, setInvalid] = useState(false);
  const request = useRef<AbortController | null>(null),
    valid = useRef(true);
  useEffect(() => {
    valid.current = true;
    const invalidate = () => {
      valid.current = false;
      request.current?.abort();
      setList({ scenarios: [], nextCursor: null });
      setInvalid(true);
    };
    window.addEventListener("wyp:identity-invalidated", invalidate);
    return () => {
      valid.current = false;
      request.current?.abort();
      window.removeEventListener("wyp:identity-invalidated", invalidate);
    };
  }, []);
  const opener = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const retry = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const button = opener.current;
    if (element.showModal) element.showModal();
    else element.setAttribute("open", "");
    element.querySelector("input")?.focus({ preventScroll: true });
    const desktop = window.matchMedia?.("(min-width: 851px)");
    const close = () => setOpen(false);
    desktop?.addEventListener("change", close);
    return () => {
      desktop?.removeEventListener("change", close);
      element.close?.();
      button?.focus({ preventScroll: true });
    };
  }, [open, invalid]);
  async function load(search: string, cursor: string | null) {
    retry.current = () => void load(search, cursor);
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError(false);
    try {
      const next = await listPlaylistScenarioCandidates(
        search,
        cursor,
        controller.signal,
      );
      if (valid.current && !controller.signal.aborted) {
        setApplied(search);
        if (!cursor && results.current) results.current.scrollTop = 0;
        setList((previous) => ({
          scenarios: cursor
            ? [
                ...new Map(
                  [...previous.scenarios, ...next.scenarios].map((item) => [
                    item.scenarioId,
                    item,
                  ]),
                ).values(),
              ]
            : next.scenarios,
          nextCursor: next.nextCursor,
        }));
      }
    } catch (error) {
      if (valid.current && !controller.signal.aborted) {
        if (
          error instanceof ApiClientError &&
          [401, 403].includes(error.status)
        )
          invalidateAccountView();
        else setError(true);
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        if (valid.current && !controller.signal.aborted) setPending(false);
      }
    }
  }
  if (invalid)
    return <p role="status">Your creator access changed. Refreshing…</p>;
  const full = selected.length >= PLAYLIST_LIMITS.items;
  const picker = (
    <>
      <div className={styles.pickerTitle}>
        <h2 id="picker-heading">Add scenarios</h2>
        {open && (
          <button
            type="button"
            className="secondary-action"
            onClick={() => setOpen(false)}
          >
            Done
          </button>
        )}
      </div>
      <form
        className={styles.search}
        onSubmit={(event) => {
          event.preventDefault();
          void load(query.trim(), null);
        }}
      >
        <label className="sr-only" htmlFor="playlist-scenario-search">
          Search your published scenarios by title or player
        </label>
        <input
          id="playlist-scenario-search"
          type="search"
          value={query}
          placeholder="Search by title or player"
          onChange={(event) => setQuery(event.target.value)}
          maxLength={100}
        />
        <button className="secondary-action" disabled={disabled}>
          Search
        </button>
      </form>
      <p role="status" className={full ? styles.limit : styles.hint}>
        {full
          ? "This playlist has 20 scenarios. Remove one to add another."
          : `Your published scenarios · ${selected.length} of 20 added`}
      </p>
      <div
        className={styles.results}
        ref={results}
        tabIndex={0}
        role="region"
        aria-label="Published scenarios"
      >
        {pending && <p role="status">Loading published scenarios…</p>}
        {!list.scenarios.length && !pending && !error && (
          <p>
            {applied
              ? "No published scenarios match."
              : "Publish a scenario before adding it to a playlist."}{" "}
            <Link href="/creator">Manage your scenarios</Link>.
          </p>
        )}
        {error && (
          <p className="field-error" role="alert">
            Published scenarios couldn’t load.{" "}
            <button
              type="button"
              className="text-button"
              onClick={() => retry.current()}
            >
              Retry
            </button>
          </p>
        )}
        <ul className={styles.candidates}>
          {list.scenarios.map((item) => {
            const added = selected.some(
              (selection) => selection.scenarioId === item.scenarioId,
            );
            return (
              <li key={item.scenarioId}>
                <div>
                  <h3>{item.title}</h3>
                  <p>
                    {item.player.displayName} · {item.map} · {item.topic} ·{" "}
                    {item.sourceKind === "youtube"
                      ? "YouTube"
                      : "Uploaded recording"}
                  </p>
                  <small className={styles.version}>
                    Published version {item.scenarioVersion}
                  </small>
                </div>
                <button
                  type="button"
                  className="secondary-action"
                  data-added={added}
                  disabled={disabled || added || full}
                  onClick={() => onAdd(item)}
                  aria-label={`${added ? "Added" : "Add"} ${item.title}`}
                >
                  {added ? "Added" : "Add"}
                </button>
              </li>
            );
          })}
        </ul>
        {list.nextCursor && !error && (
          <button
            type="button"
            className="secondary-action"
            disabled={pending || disabled}
            onClick={() => void load(applied, list.nextCursor)}
          >
            Load more published scenarios
          </button>
        )}
      </div>
    </>
  );
  return (
    <>
      <button
        id="open-picker"
        ref={opener}
        type="button"
        className={`secondary-action ${styles.opener}`}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        Add scenarios
      </button>
      {open ? (
        <dialog
          className={styles.modal}
          ref={dialog}
          aria-labelledby="picker-heading"
          onCancel={(event) => {
            event.preventDefault();
            setOpen(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              setOpen(false);
            }
          }}
        >
          {picker}
        </dialog>
      ) : (
        <section className={styles.picker}>{picker}</section>
      )}
    </>
  );
}
