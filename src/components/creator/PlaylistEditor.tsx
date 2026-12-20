"use client";
import { useState } from "react";
import Link from "next/link";
import type {
  CreatorPlaylistItem,
  CreatorPlaylistScenarioList,
  CreatorPlaylistSnapshot,
  PlaylistItemPreview,
} from "@/contracts/playlist";
import type { CreatorProfile } from "@/contracts/creator-profile";
import { CreatorProfileForm } from "@/components/account/CreatorProfileForm";
import { usePlaylistEditor } from "@/hooks/use-playlist-editor";
import { validatePlaylistDraft } from "@/lib/playlists/content";
import {
  addPlaylistItem,
  movePlaylistItem,
  removePlaylistItem,
} from "@/lib/playlists/ordering";
import { PlaylistScenarioPicker } from "./PlaylistScenarioPicker";
import { PlaylistOrderEditor } from "./PlaylistOrderEditor";
import { SaveToolbar } from "./SaveToolbar";
import { PlaylistStatus } from "./PlaylistStatus";
import styles from "./PlaylistEditor.module.css";
export function PlaylistEditor({
  initial,
  initialCandidates,
  profile,
  viewerId,
}: {
  initial: CreatorPlaylistSnapshot;
  initialCandidates: CreatorPlaylistScenarioList;
  profile: CreatorProfile;
  viewerId: string;
}) {
  const editor = usePlaylistEditor(initial, viewerId),
    { state } = editor;
  const [credit, setCredit] = useState(profile);
  const [previews, setPreviews] = useState(
    () =>
      new Map(
        initialCandidates.scenarios.map((item) => [
          `${item.scenarioId}:${item.scenarioVersion}`,
          item,
        ]),
      ),
  );
  if (state.invalid)
    return (
      <p role="status">Your creator session changed. Refreshing access…</p>
    );
  const content = state.content,
    issues = validatePlaylistDraft(content),
    locked = !!state.command || state.conflict;
  const rows: CreatorPlaylistItem[] = content.items.map(
    (selection, position) => {
      const saved = state.snapshot.items.find(
        (item) => item.selection.scenarioId === selection.scenarioId,
      );
      return {
        position,
        selection,
        preview:
          saved?.selection.scenarioVersion === selection.scenarioVersion
            ? saved.preview
            : (previews.get(
                `${selection.scenarioId}:${selection.scenarioVersion}`,
              ) ?? null),
        currentVersion:
          saved?.currentVersion ??
          previews.get(`${selection.scenarioId}:${selection.scenarioVersion}`)
            ?.scenarioVersion ??
          null,
        issues:
          saved?.selection.scenarioVersion === selection.scenarioVersion
            ? saved.issues
            : [],
      };
    },
  );
  function add(item: PlaylistItemPreview) {
    setPreviews((previous) =>
      new Map(previous).set(`${item.scenarioId}:${item.scenarioVersion}`, item),
    );
    editor.update({ ...content, items: addPlaylistItem(content.items, item) });
  }
  return (
    <div className={styles.editor}>
      <header>
        <Link
          className={styles.back}
          href="/creator/playlists"
          prefetch={false}
        >
          ← Creator Studio
        </Link>
        <div className={styles.heading}>
          <h1>{state.snapshot.draft.content.title || "Untitled playlist"}</h1>
          <PlaylistStatus
            publication={{
              ...state.snapshot.publication,
              hasUnpublishedChanges:
                state.snapshot.publication.hasUnpublishedChanges ||
                profile.displayName !== credit.displayName,
            }}
            canReview={
              !!credit.displayName &&
              state.snapshot.readiness.issues.every(
                (issue) => issue.path === "displayName",
              )
            }
            reviewed={
              state.snapshot.review?.profileRevision === credit.revision
            }
          />
        </div>
      </header>
      <SaveToolbar
        revision={state.snapshot.draft.revision}
        savedAt={state.snapshot.draft.savedAt}
        dirty={editor.dirty}
        pending={state.pending}
        conflict={state.conflict}
        unconfirmed={!!state.command}
        canSave={!issues.length}
        onSave={() => void editor.saveDraft()}
        reviewHref={`/creator/playlists/${initial.id}/review`}
        kind="playlist"
      />
      <section className={styles.details} aria-label="Playlist details">
        <label htmlFor="playlist-title">
          Playlist title
          <input
            id="playlist-title"
            value={content.title}
            maxLength={240}
            onChange={(event) =>
              editor.update({ ...content, title: event.target.value })
            }
          />
        </label>
        <label htmlFor="playlist-description">
          <span>Description (optional)</span>
          <textarea
            id="playlist-description"
            value={content.description}
            maxLength={2000}
            rows={3}
            onChange={(event) =>
              editor.update({ ...content, description: event.target.value })
            }
          />
        </label>
        <CreatorProfileForm
          initial={profile}
          viewerId={viewerId}
          onProfileChange={setCredit}
        />
      </section>
      {issues.length > 0 && (
        <ul className="field-error" role="alert">
          {issues.map((issue, i) => (
            <li key={i}>{issue.message}</li>
          ))}
        </ul>
      )}
      <div className={styles.workspace}>
        <PlaylistOrderEditor
          items={rows}
          disabled={locked}
          onMove={(id, direction) =>
            editor.update({
              ...content,
              items: movePlaylistItem(content.items, id, direction),
            })
          }
          onRemove={(id) =>
            editor.update({
              ...content,
              items: removePlaylistItem(content.items, id),
            })
          }
          onUpdate={(id, version) =>
            editor.update({
              ...content,
              items: content.items.map((item) =>
                item.scenarioId === id
                  ? { ...item, scenarioVersion: version }
                  : item,
              ),
            })
          }
        />
        <PlaylistScenarioPicker
          initial={initialCandidates}
          selected={content.items}
          onAdd={add}
          disabled={locked}
        />
      </div>
      {state.error && (
        <div className={styles.alert}>
          <p role="alert" className="field-error">
            {state.error}
          </p>
          {state.conflict && (
            <button
              type="button"
              className="secondary-action"
              onClick={() => void editor.fetchLatest()}
            >
              Compare latest saved draft
            </button>
          )}
          {state.latest && (
            <div className="creator-alert">
              <h2>Latest saved draft</h2>
              <p>
                {state.latest.draft.content.title || "Untitled playlist"} ·{" "}
                {state.latest.draft.content.items.length} scenarios
              </p>
              <ol>
                {state.latest.items.map((item) => (
                  <li key={item.selection.scenarioId}>
                    {item.preview?.title ?? item.selection.scenarioId} ·{" "}
                    {item.selection.scenarioVersion}
                  </li>
                ))}
              </ol>
              <p>
                Your local edits remain above. Loading this draft replaces them.
              </p>
              <button
                type="button"
                className="secondary-action"
                disabled={state.pending || !!state.command}
                onClick={editor.acceptLatest}
              >
                Replace my edits with this saved draft
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
