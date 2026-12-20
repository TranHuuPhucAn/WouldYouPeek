import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CreatorListResponse } from "@/contracts/creator";
import type { CreatorPlaylistListResponse } from "@/contracts/playlist";
import styles from "./studio.module.css";
import { ApiClientError } from "@/lib/client/api-response";
import { invalidateAccountView } from "@/components/auth/AuthStateSync";
import { StudioFilters, defaultView, type StudioView } from "./StudioFilters";
import {
  readStudioReturn,
  saveStudioReturn,
  type StudioReturn,
} from "./studio-return";
import { StudioTable } from "./StudioTable";

type StudioPage = CreatorListResponse | CreatorPlaylistListResponse;

type StudioItem =
  | CreatorListResponse["scenarios"][number]
  | CreatorPlaylistListResponse["playlists"][number];

function rowsOf(page: StudioPage): StudioItem[] {
  return "scenarios" in page ? page.scenarios : page.playlists;
}

export function useStudioList(
  creatorId: string,
  initial: StudioPage,
  fetchPage: (
    cursor: string | null,
    status: StudioView["status"],
    signal: AbortSignal,
    query: string,
  ) => Promise<StudioPage>,
) {
  const kind = "scenarios" in initial ? "scenarios" : "playlists";
  const key = `wyp:studio:${kind}:${creatorId}`;
  const [list, setList] = useState({
      items: rowsOf(initial),
      nextCursor: initial.nextCursor,
      view: defaultView,
      pages: 1,
    }),
    [selected, setSelected] = useState<StudioReturn>(),
    [view, setView] = useState<StudioView>(defaultView);
  const debounce = useRef<ReturnType<typeof setTimeout>>(undefined);
  const retry = useRef<() => void>(() => {});
  const [pending, setPending] = useState(false),
    [invalid, setInvalid] = useState(false),
    [error, setError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null),
    valid = useRef(true);
  useEffect(() => {
    valid.current = true;
    const point = readStudioReturn(key);
    if (point) {
      setView(point.view);
      void load(point.view, null, point);
    }
    const invalidate = () => {
      saveStudioReturn(key);
      valid.current = false;
      clearTimeout(debounce.current);
      request.current?.abort();
      setInvalid(true);
      setList({ items: [], nextCursor: null, view: defaultView, pages: 1 });
    };
    window.addEventListener("wyp:identity-invalidated", invalidate);
    return () => {
      valid.current = false;
      clearTimeout(debounce.current);
      request.current?.abort();
      window.removeEventListener("wyp:identity-invalidated", invalidate);
    };
  }, [key]);
  useEffect(() => {
    if (!selected) return;
    const frame = requestAnimationFrame(() => {
      document.getElementById(selected.linkId)?.focus({ preventScroll: true });
      if (window.scrollY !== selected.scrollY)
        window.scrollTo({ top: selected.scrollY, behavior: "instant" });
    });
    return () => cancelAnimationFrame(frame);
  }, [selected]);
  function authError(error: unknown) {
    if (error instanceof ApiClientError && [401, 403].includes(error.status)) {
      invalidateAccountView();
      return true;
    }
    return false;
  }
  async function load(
    next: StudioView,
    cursor: string | null = null,
    restore?: StudioReturn,
  ) {
    retry.current = () => void load(next, cursor, restore);
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError(null);
    try {
      const rows = new Map((cursor ? list.items : []).map((s) => [s.id, s]));
      let pages = cursor ? list.pages : 0;
      let nextCursor: string | null = cursor;
      do {
        const page: StudioPage = await fetchPage(
          nextCursor,
          next.status,
          controller.signal,
          next.query,
        );
        if (controller.signal.aborted || !valid.current) return;
        for (const item of rowsOf(page)) rows.set(item.id, item);
        nextCursor = page.nextCursor;
        pages++;
      } while (restore && nextCursor && pages < restore.pages);
      setList({ view: next, items: [...rows.values()], nextCursor, pages });
      if (restore) {
        saveStudioReturn(key);
        setSelected(restore);
      }
    } catch (error) {
      if (!controller.signal.aborted && valid.current && !authError(error))
        setError(
          cursor
            ? `More ${kind} couldn’t load.`
            : `Your ${kind} couldn’t refresh. Previous results are still shown.`,
        );
    } finally {
      if (request.current === controller) {
        request.current = null;
        setPending(false);
      }
    }
  }
  function changeFilter(next: StudioView, delay = false) {
    clearTimeout(debounce.current);
    request.current?.abort();
    request.current = null;
    saveStudioReturn(key);
    setSelected(undefined);
    setView(next);
    setPending(true);
    setError(null);
    if (delay) debounce.current = setTimeout(() => void load(next), 250);
    else void load(next);
  }

  return {
    kind,
    list,
    view,
    invalid,
    pending,
    error,
    changeFilter,
    authError,
    retry: () => retry.current(),
    loadMore: () => void load(view, list.nextCursor),
    selected: selected?.linkId,
    onSelect: (linkId: string) =>
      saveStudioReturn(key, {
        view: list.view,
        pages: list.pages,
        linkId,
        scrollY: window.scrollY,
      }),
  } as const;
}

export function StudioList({
  studio,
  children,
}: {
  studio: ReturnType<typeof useStudioList>;
  children: ReactNode;
}) {
  const { kind, list, view, pending, error, changeFilter } = studio;
  const filtered = view.status !== "all" || !!view.query.trim();
  return (
    <>
      <StudioFilters view={view} onChange={changeFilter} />
      <p role="status" className={styles.feedback}>
        {pending
          ? `Loading ${kind}…`
          : !error &&
            list.items.length > 0 && (
              <span className="sr-only">
                {list.items.length} {kind} loaded.
              </span>
            )}
      </p>
      {error && (
        <div role="alert" className="creator-alert">
          <p>{error}</p>
          <button className="text-button" onClick={studio.retry}>
            Retry loading
          </button>
        </div>
      )}
      {!pending && !error && !list.items.length && (
        <section className={styles.placeholder} role="status">
          {filtered ? (
            <>
              <h2>
                {view.query.trim()
                  ? `No matching ${kind}.`
                  : `No ${kind} in this view yet.`}
              </h2>
              <button
                className="secondary-action"
                onClick={() => changeFilter(defaultView)}
              >
                Clear filters
              </button>
            </>
          ) : (
            children
          )}
        </section>
      )}
      {list.items.length > 0 && (
        <StudioTable
          kind={kind}
          items={list.items}
          selected={studio.selected}
          onSelect={studio.onSelect}
        />
      )}
      {list.nextCursor && !error && (
        <button
          className={`secondary-action ${styles.more}`}
          aria-busy={pending}
          disabled={pending}
          onClick={studio.loadMore}
        >
          Load more {kind}
        </button>
      )}
    </>
  );
}
