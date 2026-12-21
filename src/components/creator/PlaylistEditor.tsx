"use client";
import { useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import type {
  CreatorPlaylistItem,
  CreatorPlaylistScenarioList,
  CreatorPlaylistSnapshot,
  PlaylistItemPreview,
  PlaylistDraftContent,
} from "@/contracts/playlist";
import type { CreatorProfile } from "@/contracts/creator-profile";
import { CreatorProfileForm } from "@/components/account/CreatorProfileForm";
import { usePlaylistEditor } from "@/hooks/use-playlist-editor";
import { validatePlaylistDraft } from "@/lib/playlists/content";
import { addPlaylistItem } from "@/lib/playlists/ordering";
import { PlaylistScenarioPicker } from "./PlaylistScenarioPicker";
import {
  PlaylistOrderEditor,
  type PlaylistOrderItem,
} from "./PlaylistOrderEditor";
import { SaveToolbar } from "./SaveToolbar";
import { PlaylistStatus } from "./PlaylistStatus";
import styles from "./PlaylistEditor.module.css";

function DraftComparison({
  heading,
  revision,
  content,
  rows,
  other,
}: {
  heading: string;
  revision: number;
  content: PlaylistDraftContent;
  rows: PlaylistOrderItem[];
  other: CreatorPlaylistItem[];
}) {
  return (
    <section aria-label={heading}>
      <h2>{heading}</h2>
      <p>Revision {revision}</p>
      <strong>{content.title || "Untitled playlist"}</strong>
      <p>{content.description || "No description"}</p>
      {rows.length === 0 && <p>No scenarios</p>}
      <ol>
        {rows.map(({ selection, preview, position, previousTitle }) => {
          const match = other.find(
            (row) => row.selection.scenarioId === selection.scenarioId,
          );
          const changes = !match
            ? ["Only here"]
            : [
                match.position !== position && "Different position",
                match.selection.scenarioVersion !== selection.scenarioVersion &&
                  "Different version",
              ].filter(Boolean);
          return (
            <li key={selection.scenarioId}>
              {preview?.title ??
                (previousTitle
                  ? previousTitle + " (previous title)"
                  : selection.scenarioId)}{" "}
              · {selection.scenarioVersion}
              {changes.length > 0 && (
                <p className={styles.limit}>{changes.join(" · ")}</p>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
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
  const error = useRef<HTMLParagraphElement>(null);
  const title = useRef<HTMLInputElement>(null);
  const resolving = useRef(false);
  useLayoutEffect(() => {
    if (state.conflict) {
      // A save can finish while the creator is already typing their next edit.
      if (!document.activeElement?.matches("input, textarea"))
        error.current?.focus();
    } else if (resolving.current) title.current?.focus();
    resolving.current = state.conflict;
  }, [state.conflict, state.error, state.latest]);
  const [previews, setPreviews] = useState(
    () =>
      new Map(
        [
          ...initialCandidates.scenarios,
          ...initial.items.flatMap((item) => item.preview ?? []),
        ].map((item) => [`${item.scenarioId}:${item.scenarioVersion}`, item]),
      ),
  );
  if (state.invalid)
    return (
      <p role="status">Your creator session changed. Refreshing access…</p>
    );
  const content = state.content,
    issues = validatePlaylistDraft(content),
    ready =
      !!credit.displayName &&
      state.snapshot.readiness.issues.every(
        (issue) => issue.path === "displayName",
      ),
    locked = state.conflict;
  const rows: PlaylistOrderItem[] = content.items.map((selection, position) => {
    const saved = state.snapshot.items.find(
      (item) => item.selection.scenarioId === selection.scenarioId,
    );
    return {
      position,
      selection,
      previousTitle: saved?.preview?.title,
      savedVersion: saved?.selection.scenarioVersion,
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
  });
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
            canReview={ready}
            reviewed={
              state.snapshot.review?.profileRevision === credit.revision
            }
          />
        </div>
        {state.snapshot.publication.availability === "blocked" && (
          <p className={styles.limit}>
            This playlist is unavailable for new starts. Resolve any affected
            scenarios, then review and republish the playlist. Saved runs keep
            their original sequence.
          </p>
        )}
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
        reviewHref={
          ready ? `/creator/playlists/${initial.id}/review` : undefined
        }
        kind="playlist"
      />
      {state.error && (
        <div className={styles.alert}>
          <p role="alert" ref={error} tabIndex={-1} className="field-error">
            {state.error}
          </p>
          {state.conflict && !state.latest && (
            <button
              type="button"
              className="secondary-action"
              onClick={() => void editor.fetchLatest()}
            >
              Compare latest saved draft
            </button>
          )}
          {state.latest && (
            <>
              <div className={styles.comparison}>
                <DraftComparison
                  heading="My edits"
                  revision={state.snapshot.draft.revision}
                  content={content}
                  rows={rows}
                  other={state.latest.items}
                />
                <DraftComparison
                  heading="Latest saved draft"
                  revision={state.latest.draft.revision}
                  content={state.latest.draft.content}
                  rows={state.latest.items}
                  other={rows}
                />
              </div>
              <p>
                Keep your edits to continue editing. Your next save will replace
                the entire saved draft. Loading the saved draft discards your
                edits.
              </p>
              <button
                type="button"
                className="secondary-action"
                onClick={editor.keepEdits}
              >
                Keep my edits
              </button>
              <button
                type="button"
                className="secondary-action"
                onClick={editor.acceptLatest}
              >
                Replace my edits with this saved draft
              </button>
            </>
          )}
        </div>
      )}
      <section className={styles.details} aria-label="Playlist details">
        <label htmlFor="playlist-title">
          Playlist title
          <input
            ref={title}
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
      {!ready && !editor.dirty && (
        <div className={styles.limit}>
          <strong>Before review</strong>
          {state.snapshot.readiness.issues
            .filter(
              (issue) =>
                !issue.path.startsWith("items.") &&
                (issue.path !== "displayName" || !credit.displayName),
            )
            .map((issue, index) => (
              <p key={index}>{issue.message}</p>
            ))}
          {rows.some((item) => item.issues.length > 0) && (
            <p>Resolve the unavailable scenarios in Playlist order.</p>
          )}
        </div>
      )}
      {issues.length > 0 && (
        <ul className="field-error" role="alert">
          {issues.map((issue, i) => (
            <li key={i}>{issue.message}</li>
          ))}
        </ul>
      )}
      <div className={styles.workspace}>
        <PlaylistOrderEditor
          key={state.resetKey}
          items={rows}
          disabled={locked}
          onChange={(items) => editor.update({ ...content, items })}
        />
        <PlaylistScenarioPicker
          initial={initialCandidates}
          selected={content.items}
          onAdd={add}
          disabled={locked}
        />
      </div>
    </div>
  );
}
