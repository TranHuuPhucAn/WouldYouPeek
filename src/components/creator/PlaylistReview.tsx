"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type {
  PlaylistCommand,
  PlaylistReviewPreview,
  CreatorPlaylistSnapshot,
  PublishPlaylistRequest,
  PlaylistReviewChecklist,
  ReviewPlaylistRequest,
} from "@/contracts/playlist";
import { PLAYLIST_REVIEW_CHECKLIST_KEYS } from "@/contracts/playlist";
import {
  getCreatorPlaylistReview,
  getCreatorPlaylist,
  publishCreatorPlaylist,
  reviewCreatorPlaylist,
  unpublishCreatorPlaylist,
} from "@/lib/client/creator-playlist-api";
import { validatePlaylistContinuity } from "@/lib/client/playlist-validation";
import { ApiClientError } from "@/lib/client/api-response";
import { invalidateAccountView } from "@/components/auth/AuthStateSync";
import { PlaylistItemList } from "./PlaylistItemList";
import { LandscapePlaylistCard } from "@/components/library/PlaylistCard";
import styles from "./Review.module.css";
import { ReviewChecklist, UnpublishButton } from "./ReviewControls";
import { PlaylistStatus } from "./PlaylistStatus";
const labels: Record<keyof PlaylistReviewChecklist, string> = {
  orderChecked: "I checked the title, description and scenario order.",
  selectedVersionsChecked:
    "I checked the selected scenario versions and their availability.",
  mixedPlayersChecked:
    "I checked all included players and the complete sequence.",
  creditChecked: "I checked the public creator credit shown above.",
};
const emptyChecklist = () =>
  Object.fromEntries(
    PLAYLIST_REVIEW_CHECKLIST_KEYS.map((key) => [key, false]),
  ) as PlaylistReviewChecklist;
type Command =
  | { kind: "review"; input: ReviewPlaylistRequest }
  | { kind: "publish"; input: PublishPlaylistRequest }
  | { kind: "unpublish"; input: PlaylistCommand };
function issueTarget(path: string) {
  if (path === "displayName") return "playlist-credit";
  if (path === "items") return "playlist-order";
  const position = path.match(/^items\.(\d+)/)?.[1];
  if (position) return "playlist-item-" + position;
  return path === "description" ? "playlist-description" : "playlist-title";
}

export function PlaylistReview({
  initial,
  initialPreview,
  initialError,
  viewerId,
}: {
  initial: CreatorPlaylistSnapshot;
  initialPreview: PlaylistReviewPreview | null;
  initialError?: string;
  viewerId: string;
}) {
  const saved = initialPreview?.playlist ?? initial;
  const [playlist, setPlaylist] = useState(saved),
    [preview, setPreview] = useState(initialPreview),
    [checklist, setChecklist] = useState<PlaylistReviewChecklist>(
      saved.review?.checklist ?? emptyChecklist,
    ),
    [action, setAction] = useState<Command["kind"] | "reload" | null>(null),
    [error, setError] = useState<string | null>(initialError ?? null),
    [unresolved, setUnresolved] = useState(false),
    [conflict, setConflict] = useState(!!initialError),
    [invalid, setInvalid] = useState(false),
    [notice, setNotice] = useState<string | null>(null);
  const pending = action !== null;
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    feedback.current?.focus();
  }, [notice, error]);
  const request = useRef<AbortController | null>(null),
    command = useRef<Command | null>(null),
    valid = useRef(true),
    current = useRef(playlist),
    owner = useRef(viewerId);
  current.current = playlist;
  useEffect(() => {
    valid.current = true;
    const invalidate = () => {
      valid.current = false;
      request.current?.abort();
      command.current = null;
      setPreview(null);
      setInvalid(true);
    };
    window.addEventListener("wyp:identity-invalidated", invalidate);
    return () => {
      valid.current = false;
      request.current?.abort();
      window.removeEventListener("wyp:identity-invalidated", invalidate);
    };
  }, []);
  useEffect(() => {
    if (owner.current !== viewerId) {
      valid.current = false;
      request.current?.abort();
      setInvalid(true);
      setPreview(null);
    }
  }, [viewerId]);
  function authFailure(error: unknown) {
    if (error instanceof ApiClientError && [401, 403].includes(error.status)) {
      invalidateAccountView();
      return true;
    }
    return false;
  }
  async function execute(next: Command) {
    if (request.current || !valid.current) return;
    const controller = new AbortController();
    request.current = controller;
    command.current = next;
    setAction(next.kind);
    setError(null);
    setNotice(null);
    try {
      const result =
        next.kind === "review"
          ? await reviewCreatorPlaylist(
              initial.id,
              next.input,
              controller.signal,
            )
          : next.kind === "publish"
            ? await publishCreatorPlaylist(
                initial.id,
                next.input,
                controller.signal,
              )
            : await unpublishCreatorPlaylist(
                initial.id,
                next.input,
                controller.signal,
              );
      if (controller.signal.aborted || !valid.current) return;
      validatePlaylistContinuity(result.playlist, current.current);
      // A retry returns the original receipt together with the *current* owner snapshot.
      // Newer edits and changed source or credit can invalidate a successful command.
      const latest = result.playlist;
      const superseded =
        latest.revision !== next.input.expectedRevision + 1 ||
        latest.draft.revision !== current.current.draft.revision ||
        (next.kind !== "unpublish" &&
          (!latest.review ||
            latest.review.profileRevision !== preview?.profileRevision)) ||
        (next.kind === "publish" &&
          (latest.publication.currentVersion !== result.publishedVersion ||
            latest.publication.availability !== "available"));
      setPlaylist(latest);
      if (superseded) {
        setPreview(null);
        setChecklist(emptyChecklist());
        setConflict(true);
        setNotice(
          "The action was saved, but the playlist, credit or availability changed. Reload the latest review to continue.",
        );
      } else {
        // Review/publication changes the owner revision, while this preview's draft stays identical.
        setPreview((saved) =>
          saved ? { ...saved, playlist: result.playlist } : null,
        );
        setChecklist(result.playlist.review?.checklist ?? emptyChecklist());
        setConflict(false);
        setNotice(
          next.kind === "review"
            ? "Saved revision reviewed. You can publish it now."
            : next.kind === "publish"
              ? "Playlist published. Players can now open it in the Library."
              : "Playlist withdrawn. Players can still resume and review saved runs.",
        );
      }
      command.current = null;
      setUnresolved(false);
    } catch (error) {
      if (controller.signal.aborted || !valid.current || authFailure(error))
        return;
      const rejected =
        error instanceof ApiClientError &&
        error.status >= 400 &&
        error.status < 500;
      const stale =
        error instanceof ApiClientError &&
        (error.status === 409 || error.code === "DRAFT_NOT_READY");
      if (rejected) command.current = null;
      setUnresolved(!rejected);
      setConflict(stale);
      setError(
        stale
          ? "The draft, credit or scenario availability changed. Reload and review the latest draft."
          : rejected
            ? error.message
            : "We couldn’t confirm this action. Retry the same action to safely recover its result.",
      );
    } finally {
      if (request.current === controller) {
        request.current = null;
        setAction(null);
      }
    }
  }
  async function reloadReview() {
    if (request.current || !valid.current || command.current) return;
    const controller = new AbortController();
    request.current = controller;
    setAction("reload");
    setError(null);
    setNotice(null);
    try {
      const latest = await getCreatorPlaylist(initial.id, controller.signal);
      validatePlaylistContinuity(latest, current.current);
      const nextPreview = latest.readiness.canReview
        ? await getCreatorPlaylistReview(
            initial.id,
            latest.revision,
            controller.signal,
          )
        : null;
      if (controller.signal.aborted || !valid.current) return;
      setPlaylist(nextPreview?.playlist ?? latest);
      setPreview(nextPreview);
      setChecklist(
        (nextPreview?.playlist ?? latest).review?.checklist ?? emptyChecklist(),
      );
      setConflict(false);
      setNotice(null);
    } catch (error) {
      if (!controller.signal.aborted && valid.current && !authFailure(error))
        setError("The latest review couldn’t load. Try again.");
    } finally {
      if (request.current === controller) {
        request.current = null;
        setAction(null);
      }
    }
  }
  const base = () => ({
    requestId: crypto.randomUUID(),
    expectedRevision: playlist.revision,
  });
  const canReview = playlist.readiness.canReview && !!preview && !conflict;
  const players = [
    ...new Map(
      preview?.items.map(({ player }) => [player.id, player]),
    ).values(),
  ];
  const { publication } = playlist;
  const visible =
    publication.state === "published" &&
    publication.availability === "available";
  const publishLabel =
    publication.state === "never_published"
      ? "Publish playlist"
      : visible
        ? "Publish update"
        : "Republish";
  const locked = pending || unresolved || conflict;
  if (invalid)
    return (
      <p role="status">Your creator session has changed. Refreshing access…</p>
    );
  return (
    <div className={styles.review}>
      <header className={styles.header}>
        <Link href={`/creator/playlists/${initial.id}`} prefetch={false}>
          ← Edit playlist draft
        </Link>
        <p>Playlist review · Revision {playlist.draft.revision}</p>
        <h1>{playlist.draft.content.title || "Untitled playlist"}</h1>
        <PlaylistStatus
          publication={playlist.publication}
          reviewed={!!playlist.review}
          canReview={playlist.readiness.canReview}
        />
      </header>
      {!playlist.readiness.canReview && (
        <section className={styles.warning}>
          <h2>Resolve these items before review</h2>
          <ul>
            {playlist.readiness.issues.map((issue, index) => (
              <li key={index}>
                <Link
                  prefetch={false}
                  href={`/creator/playlists/${playlist.id}#${issueTarget(issue.path)}`}
                >
                  {issue.path.startsWith("items.") &&
                    `Position ${Number(issue.path.split(".")[1]) + 1} · `}
                  {issue.message}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {playlist.publication.availability === "blocked" && (
        <section className={styles.warning}>
          <h2>New starts are blocked</h2>
          <ul>
            {playlist.publication.issues.map((issue, index) => (
              <li key={index}>
                Published position {Number(issue.path.split(".")[1]) + 1} ·{" "}
                {issue.message}
              </li>
            ))}
          </ul>
          <p>
            Restoring a scenario alone won’t reopen this playlist. Review and
            republish the playlist once all selections are available. Operator
            restrictions still apply.
          </p>
        </section>
      )}
      {preview && (
        <section aria-label="Saved playlist preview" className={styles.preview}>
          <div className={styles.summary}>
            <LandscapePlaylistCard
              sequenceHref="#playlist-sequence"
              playlist={{
                title: playlist.draft.content.title,
                description: playlist.draft.content.description,
                itemCount: preview.items.length,
                credit: preview.credit,
                players,
              }}
            />
            <dl>
              <dt>Full description</dt>
              <dd>{playlist.draft.content.description || "No description"}</dd>
              <dt>Included players</dt>
              <dd>{players.map((player) => player.displayName).join(", ")}</dd>
              <dt>Public creator name</dt>
              <dd>{preview.credit.displayName}</dd>
            </dl>
          </div>
          <div className={styles.sequence}>
            <h2>Playlist order</h2>
            <PlaylistItemList preview={preview} />
          </div>
        </section>
      )}
      <ReviewChecklist
        keys={PLAYLIST_REVIEW_CHECKLIST_KEYS}
        labels={labels}
        checklist={checklist}
        onChange={setChecklist}
        reviewed={!!playlist.review}
        pending={action === "review"}
        disabled={locked || !canReview}
        onReview={() => {
          if (preview)
            void execute({
              kind: "review",
              input: {
                ...base(),
                profileRevision: preview.profileRevision,
                checklist: { ...checklist },
              },
            });
        }}
      >
        Check the saved versions and public credit. Changing the draft or your
        public creator name requires a fresh review.
      </ReviewChecklist>
      <section className={styles.panel}>
        <h2>Publication</h2>
        <p>
          {conflict || unresolved
            ? "Confirm the latest state before continuing."
            : visible && !publication.hasUnpublishedChanges
              ? "The Library entry matches these details, versions and credit."
              : "Publish the reviewed version for new players. Existing runs keep their saved order, scenario versions and credit."}
        </p>
        {error && (
          <div
            className={styles.error}
            tabIndex={-1}
            ref={feedback}
            role="alert"
          >
            <p>{error}</p>
            {unresolved ? (
              <button
                className="secondary-action"
                disabled={pending}
                onClick={() => command.current && void execute(command.current)}
              >
                Retry the same action
              </button>
            ) : (
              <button
                className="secondary-action"
                disabled={pending}
                onClick={() => void reloadReview()}
              >
                Reload latest review
              </button>
            )}
          </div>
        )}
        {notice && (
          <div
            role="status"
            className={conflict ? styles.warning : styles.success}
            tabIndex={-1}
            ref={feedback}
          >
            {notice}
          </div>
        )}
        {conflict && !error && (
          <button
            className="secondary-action"
            disabled={pending}
            onClick={() => void reloadReview()}
          >
            Reload latest review
          </button>
        )}
        <div className={styles.row}>
          {(!visible || publication.hasUnpublishedChanges) && (
            <button
              className="primary-action"
              aria-busy={action === "publish"}
              disabled={locked || !canReview || !playlist.review}
              onClick={() => {
                if (playlist.review)
                  void execute({
                    kind: "publish",
                    input: { ...base(), reviewId: playlist.review.id },
                  });
              }}
            >
              {publishLabel}
            </button>
          )}
          {visible && !conflict && !unresolved && (
            <Link
              className={
                publication.hasUnpublishedChanges
                  ? "secondary-action"
                  : "primary-action"
              }
              prefetch={false}
              href={`/library/playlists/${playlist.id}`}
            >
              View Library entry
            </Link>
          )}
          <Link
            className="secondary-action"
            prefetch={false}
            href="/creator/playlists"
          >
            Back to Studio
          </Link>
          {publication.state === "published" && (
            <UnpublishButton
              kind="playlist"
              disabled={locked}
              onConfirm={() =>
                void execute({ kind: "unpublish", input: base() })
              }
            >
              This removes the playlist from the Library and prevents new
              starts. Players can still resume and review saved runs. You’ll
              need to review it again before republishing.
            </UnpublishButton>
          )}
        </div>
      </section>
    </div>
  );
}
