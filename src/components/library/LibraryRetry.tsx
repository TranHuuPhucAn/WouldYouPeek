"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Recovery } from "@/components/Recovery";
import { libraryHref, type Progress } from "@/contracts/progress";
import type { PlayerListResponse } from "@/contracts/player";
import type { LibraryPlaylistResponse } from "@/contracts/playlist";
import { listLibraryPlayers } from "@/lib/client/library-api";
import { listLibraryPlaylists } from "@/lib/client/playlist-api";
import { ExploreLibrary } from "./ExploreLibrary";
import { PlaylistLibrary } from "./PlaylistLibrary";

export function RetrySavedSession() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button
      className="secondary-action"
      disabled={pending}
      aria-busy={pending}
      onClick={() => startTransition(() => router.refresh())}
    >
      Retry saved session
    </button>
  );
}

export function LibraryRetry({
  playlists,
  ...filters
}: {
  playlists?: boolean;
  query: string;
  progress?: Progress;
}) {
  const [result, setResult] = useState<
    PlayerListResponse | LibraryPlaylistResponse
  >();
  const [pending, setPending] = useState(false);
  const request = useRef<AbortController | null>(null);
  const target = useRef<HTMLDivElement>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (result && document.activeElement === document.body)
      target.current?.focus();
  }, [result]);
  async function retry() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    try {
      const page = await (playlists
        ? listLibraryPlaylists(filters, controller.signal)
        : listLibraryPlayers({ ...filters, rows: true }, controller.signal));
      if (!controller.signal.aborted) setResult(page);
    } catch {
      // Leave the retry and search available without exposing server details.
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }
  if (result)
    return (
      <div ref={target} tabIndex={-1}>
        {"playlists" in result ? (
          <PlaylistLibrary {...filters} initial={result} />
        ) : (
          <ExploreLibrary {...filters} initialPlayers={result} />
        )}
      </div>
    );
  return (
    <Recovery
      inline
      failed
      title={
        playlists ? "Playlists couldn’t load." : "The library couldn’t load."
      }
      description={
        pending ? "Loading results…" : "Check your connection and try again."
      }
    >
      <a
        className="primary-action"
        href={libraryHref(
          playlists ? "/library/playlists" : "/library",
          filters.query,
          filters.progress,
        )}
        aria-busy={pending}
        aria-disabled={pending}
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
            return;
          event.preventDefault();
          void retry();
        }}
      >
        {playlists ? "Retry playlists" : "Retry library"}
      </a>
    </Recovery>
  );
}
