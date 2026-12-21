import Link from "next/link";
import { useEffect, useState } from "react";
import type { CreatorScenarioSummary } from "@/contracts/creator";
import type { CreatorPlaylistSummary } from "@/contracts/playlist";
import styles from "./studio.module.css";

const states = {
  published: "Published",
  never_published: "Private draft",
  withdrawn: "Withdrawn",
};

export function StudioTable({
  kind,
  items,
  selected,
  onSelect,
}: {
  kind: "scenarios" | "playlists";
  items: (CreatorScenarioSummary | CreatorPlaylistSummary)[];
  selected?: string;
  onSelect: (linkId: string) => void;
}) {
  const [localTime, setLocalTime] = useState<Intl.DateTimeFormat>();
  useEffect(() => {
    setLocalTime(
      new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }),
    );
  }, []);

  return (
    <table aria-label={`Your ${kind}`} className={styles.table}>
      <thead>
        <tr>
          <th scope="col">{kind === "scenarios" ? "Scenario" : "Playlist"}</th>
          <th scope="col">Publication</th>
          <th scope="col">Draft status</th>
          <th scope="col">Actions</th>
        </tr>
      </thead>
      <tbody>
        {items.map((item) => {
          const {
            id,
            title,
            publication,
            savedAt,
            draftRevision,
            canReview,
            reviewed,
          } = item;
          const href = `/creator/${kind}/${id}`;
          const hidden =
            "operatorVisibility" in publication &&
            publication.operatorVisibility.hidden;
          const blocked =
            "availability" in publication &&
            publication.availability === "blocked";
          const saved = new Date(savedAt);
          function action(name: string) {
            return {
              id: `studio-${id}-${name}`,
              onClick(event: React.MouseEvent<HTMLAnchorElement>) {
                if (
                  !event.ctrlKey &&
                  !event.metaKey &&
                  !event.shiftKey &&
                  !event.altKey
                )
                  onSelect(event.currentTarget.id);
              },
            };
          }
          return (
            <tr key={id} data-selected={selected?.startsWith(`studio-${id}-`)}>
              <th scope="row">
                <Link
                  {...action("title")}
                  className={styles.title}
                  href={href}
                  prefetch={false}
                >
                  {title ||
                    (kind === "scenarios"
                      ? "Untitled scenario"
                      : "Untitled playlist")}
                </Link>
                <div className={styles.meta}>
                  {"itemCount" in item && (
                    <>
                      {item.itemCount} {item.itemCount === 1 ? "item" : "items"}{" "}
                      ·{" "}
                    </>
                  )}
                  Saved{" "}
                  <time dateTime={savedAt} title={savedAt}>
                    {localTime?.format(saved) ?? saved.toUTCString()}
                  </time>{" "}
                  · Draft {draftRevision}
                </div>
              </th>
              <td>
                <span
                  className={styles.state}
                  data-live={
                    publication.state === "published" && !hidden && !blocked
                  }
                >
                  {states[publication.state]}
                </span>
                {hidden && (
                  <>
                    <span className={styles.warning}>Hidden by operator</span>
                    <span className={styles.meta}>
                      {publication.operatorVisibility.reason}
                    </span>
                  </>
                )}
              </td>
              <td>
                <span>
                  {reviewed
                    ? "Reviewed"
                    : canReview
                      ? "Ready for review"
                      : "Incomplete"}
                </span>
                {publication.hasUnpublishedChanges &&
                  publication.state !== "never_published" && (
                    <span className={styles.warning}>Unpublished changes</span>
                  )}
                {(hidden || blocked) && (
                  <span className={styles.warning}>Needs attention</span>
                )}
              </td>
              <td>
                <div className={styles.actions}>
                  <Link
                    {...action("edit")}
                    className="secondary-action"
                    href={href}
                    prefetch={false}
                  >
                    Edit draft
                  </Link>
                  <Link
                    {...action("review")}
                    className={styles.review}
                    href={href + "/review"}
                    prefetch={false}
                  >
                    Review →
                  </Link>
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
