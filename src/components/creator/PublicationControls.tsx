"use client";
import type { ReactNode } from "react";
import Link from "next/link";
import type { CreatorScenarioSnapshot } from "@/contracts/creator";
import { UnpublishButton } from "./ReviewControls";
import styles from "./Review.module.css";

export function PublicationControls({
  scenario,
  disabled,
  publishing,
  unsupported,
  uncertain,
  onPublish,
  onUnpublish,
  children,
}: {
  scenario: CreatorScenarioSnapshot;
  disabled: boolean;
  publishing?: boolean;
  unsupported?: boolean;
  uncertain?: boolean;
  onPublish: () => void;
  onUnpublish: () => void;
  children?: ReactNode;
}) {
  const { publication, draft } = scenario;
  const published = publication.state === "published";
  const visible =
    published && !publication.operatorVisibility.hidden && !unsupported;
  const canChange = !published || publication.hasUnpublishedChanges;
  function publicationMessage() {
    if (unsupported) return "This recording can’t be published on this site.";
    if (uncertain) return "Confirm the latest state before continuing.";
    if (publication.operatorVisibility.hidden) return "New starts are blocked.";
    if (published)
      return canChange
        ? "The earlier version stays in the Library until you publish the update or withdraw it."
        : "The Library entry matches this saved revision.";
    return scenario.review
      ? "Publish the reviewed revision to make it available in the Library."
      : "Mark this revision reviewed, then publish it for new players.";
  }
  return (
    <section className={styles.panel}>
      <h2>Publication</h2>
      <p>
        {draft.content.title || "Untitled scenario"} · Saved revision{" "}
        {draft.revision}
        <br />
        {draft.content.source.title || "Source not supplied"} ·{" "}
        {draft.content.source.uploader || "Uploader not supplied"}
      </p>
      {publication.operatorVisibility.hidden && (
        <div className={styles.warning}>
          <strong>Hidden by operator</strong>
          <p>{publication.operatorVisibility.reason}</p>
          <p>
            You can edit and publish a corrected version. It will stay hidden
            until the operator restores visibility.
          </p>
        </div>
      )}
      <p>{publicationMessage()} Existing sessions keep their saved version.</p>
      {children}
      <div className={styles.row}>
        {canChange && (
          <button
            type="button"
            className="primary-action"
            aria-busy={publishing}
            disabled={
              disabled ||
              unsupported ||
              !scenario.review ||
              !scenario.readiness.canReview
            }
            onClick={onPublish}
          >
            {published
              ? "Publish update"
              : publication.state === "withdrawn"
                ? "Republish"
                : "Publish scenario"}
          </button>
        )}
        {visible && !uncertain && (
          <Link
            className={canChange ? "secondary-action" : "primary-action"}
            prefetch={false}
            href={`/library/${scenario.id}`}
          >
            View Library entry
          </Link>
        )}
        <Link className="secondary-action" prefetch={false} href="/creator">
          Back to Studio
        </Link>
        {published && (
          <UnpublishButton
            kind="scenario"
            disabled={disabled}
            onConfirm={onUnpublish}
          >
            This removes the scenario from the Library and prevents new starts,
            including playlists that use it. Players can still resume and review
            saved practice. You’ll need to review it again before republishing.
          </UnpublishButton>
        )}
      </div>
    </section>
  );
}
