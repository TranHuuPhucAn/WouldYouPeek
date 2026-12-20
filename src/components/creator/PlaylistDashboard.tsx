"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { CreatorPlaylistListResponse } from "@/contracts/playlist";
import { StudioList, useStudioList } from "./StudioList";
import {
  createCreatorPlaylist,
  listCreatorPlaylists,
} from "@/lib/client/creator-playlist-api";
import { StudioHeader } from "./StudioHeader";
export function PlaylistDashboard({
  initial,
  creatorId,
}: {
  initial: CreatorPlaylistListResponse;
  creatorId: string;
}) {
  const router = useRouter();
  const studio = useStudioList(creatorId, initial, listCreatorPlaylists);
  const [creating, setCreating] = useState(false),
    [createError, setCreateError] = useState(false);
  const createRequest = useRef<AbortController | null>(null),
    createId = useRef<string | null>(null),
    valid = useRef(true);
  useEffect(() => {
    valid.current = true;
    const invalidate = () => {
      valid.current = false;
      createRequest.current?.abort();
    };
    window.addEventListener("wyp:identity-invalidated", invalidate);
    return () => {
      valid.current = false;
      createRequest.current?.abort();
      window.removeEventListener("wyp:identity-invalidated", invalidate);
    };
  }, []);
  async function createDraft() {
    if (createRequest.current || !valid.current) return;
    const controller = new AbortController();
    createRequest.current = controller;
    createId.current ??= crypto.randomUUID();
    setCreating(true);
    setCreateError(false);
    try {
      const result = await createCreatorPlaylist(
        { requestId: createId.current },
        controller.signal,
      );
      if (!controller.signal.aborted && valid.current)
        router.push(`/creator/playlists/${result.playlist.id}`);
    } catch (error) {
      if (
        !controller.signal.aborted &&
        valid.current &&
        !studio.authError(error)
      )
        setCreateError(true);
    } finally {
      if (createRequest.current === controller) {
        createRequest.current = null;
        setCreating(false);
      }
    }
  }
  if (studio.invalid)
    return (
      <p role="status">Your sign-in changed. Refreshing creator access…</p>
    );
  return (
    <>
      <StudioHeader active="Playlists">
        <button
          className="primary-action"
          disabled={creating}
          onClick={() => void createDraft()}
        >
          {creating
            ? "Creating…"
            : createError
              ? "Retry creating draft"
              : "New playlist →"}
        </button>
      </StudioHeader>
      {createError && (
        <p role="alert" className="field-error">
          We couldn’t confirm draft creation. Retry to recover the same draft.
        </p>
      )}
      <StudioList studio={studio}>
        <h2>Create your first playlist</h2>
        <p>
          Choose New playlist to start a private draft and arrange your
          published scenarios in play order.
        </p>
      </StudioList>
    </>
  );
}
