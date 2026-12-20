"use client";
import { useEffect, useRef, useState } from "react";
import { NewScenario } from "./NewScenario";
import { CreationRecovery } from "./CreationRecovery";
import {
  creationKey,
  recoverCreation,
  type ScenarioCreationState,
} from "./creation-storage";
import type { CreatorListResponse } from "@/contracts/creator";
import styles from "./studio.module.css";
import { StudioHeader } from "./StudioHeader";
import { listCreatorScenarios } from "@/lib/client/creator-api";
import { ApiClientError } from "@/lib/client/api-response";
import { invalidateAccountView } from "@/components/auth/AuthStateSync";
import { StudioFilters, defaultView, type StudioView } from "./StudioFilters";
import {
  readStudioReturn,
  saveStudioReturn,
  type StudioReturn,
} from "./studio-return";
import { StudioTable } from "./StudioTable";
export function CreatorDashboard({
  initial,
  creatorId,
}: {
  initial: CreatorListResponse;
  creatorId?: string;
}) {
  const key = `wyp:studio:scenarios:${creatorId ?? "sample"}`;
  const [list, setList] = useState({ ...initial, view: defaultView, pages: 1 }),
    [selected, setSelected] = useState<StudioReturn>(),
    [view, setView] = useState<StudioView>(defaultView);
  const debounce = useRef<ReturnType<typeof setTimeout>>(undefined);
  const retry = useRef<() => void>(() => {});
  const [pending, setPending] = useState(false),
    [creating, setCreating] = useState(false),
    [invalid, setInvalid] = useState(false),
    [error, setError] = useState<string | null>(null);
  const storageKey = creationKey(creatorId);
  const [recovery, setRecovery] = useState<ScenarioCreationState | null>(null);
  useEffect(() => {
    if (creating) return;
    const read = () => setRecovery(recoverCreation(storageKey));
    const sync = (event: StorageEvent) => {
      if (!event.key || event.key === storageKey) read();
    };
    read();
    window.addEventListener("storage", sync);
    window.addEventListener("pageshow", read);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener("pageshow", read);
    };
  }, [creating, storageKey]);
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
      setList({ scenarios: [], nextCursor: null, view: defaultView, pages: 1 });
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
      const rows = new Map(
        (cursor ? list.scenarios : []).map((s) => [s.id, s]),
      );
      let pages = cursor ? list.pages : 0;
      let nextCursor: string | null = cursor;
      do {
        const page: CreatorListResponse = await listCreatorScenarios(
          nextCursor,
          next.status,
          controller.signal,
          next.query,
        );
        if (controller.signal.aborted || !valid.current) return;
        for (const item of page.scenarios) rows.set(item.id, item);
        nextCursor = page.nextCursor;
        pages++;
      } while (restore && nextCursor && pages < restore.pages);
      setList({ view: next, scenarios: [...rows.values()], nextCursor, pages });
      if (restore) {
        saveStudioReturn(key);
        setSelected(restore);
      }
    } catch (error) {
      if (!controller.signal.aborted && valid.current && !authError(error))
        setError(
          cursor
            ? "More scenarios couldn’t load."
            : "Your scenarios couldn’t refresh. Previous results are still shown.",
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
  const filtered = view.status !== "all" || !!view.query.trim();
  if (invalid)
    return (
      <p role="status">Your sign-in changed. Refreshing creator access…</p>
    );
  if (creating)
    return (
      <NewScenario
        key={creatorId}
        creatorId={creatorId}
        onBack={(created) => {
          setCreating(false);
          if (created) changeFilter(defaultView);
        }}
      />
    );
  return (
    <>
      <StudioHeader active={creatorId ? "Scenarios" : undefined}>
        {!recovery && (
          <button className="primary-action" onClick={() => setCreating(true)}>
            New scenario →
          </button>
        )}
      </StudioHeader>
      {recovery && (
        <CreationRecovery
          key={recovery.requestId}
          work={recovery}
          storageKey={storageKey}
          onContinue={() => setCreating(true)}
          onDiscard={() => setRecovery(recoverCreation(storageKey))}
        />
      )}
      <StudioFilters view={view} onChange={changeFilter} />
      <p role="status" className={styles.feedback}>
        {pending
          ? "Loading scenarios…"
          : !error &&
            list.scenarios.length > 0 && (
              <span className="sr-only">
                {list.scenarios.length} scenarios loaded.
              </span>
            )}
      </p>
      {error && (
        <div role="alert" className="creator-alert">
          <p>{error}</p>
          <button className="text-button" onClick={() => retry.current()}>
            Retry loading
          </button>
        </div>
      )}
      {!pending && !error && !list.scenarios.length && (
        <section className={styles.placeholder} role="status">
          {filtered ? (
            <>
              <h2>
                {view.query.trim()
                  ? "No matching scenarios."
                  : "No scenarios in this view yet."}
              </h2>
              <button
                className="secondary-action"
                onClick={() => changeFilter(defaultView)}
              >
                Clear filters
              </button>
            </>
          ) : recovery ? (
            <h2>No private drafts yet.</h2>
          ) : (
            <>
              <h2>Your first scenario starts with one moment.</h2>
              <p>
                Save a video moment privately, add your reasoning and review it
                before players see it.
              </p>
              <button
                className="secondary-action"
                onClick={() => setCreating(true)}
              >
                Create your first scenario
              </button>
            </>
          )}
        </section>
      )}
      {list.scenarios.length > 0 && (
        <StudioTable
          items={list.scenarios}
          selected={selected?.linkId}
          onSelect={(linkId) =>
            saveStudioReturn(key, {
              view: list.view,
              pages: list.pages,
              linkId,
              scrollY: window.scrollY,
            })
          }
        />
      )}
      {list.nextCursor && !error && (
        <button
          className={`secondary-action ${styles.more}`}
          aria-busy={pending}
          disabled={pending}
          onClick={() => void load(view, list.nextCursor)}
        >
          Load more scenarios
        </button>
      )}
    </>
  );
}
