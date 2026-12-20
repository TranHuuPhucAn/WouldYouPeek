import type { CreatorFilter } from "@/contracts/creator";
import styles from "./studio.module.css";

export type StudioView = {
  status: CreatorFilter;
  query: string;
};
export const defaultView: StudioView = { status: "all", query: "" };
export const publicationFilters = {
  all: "All",
  unpublished: "Private drafts",
  published: "Published",
  withdrawn: "Withdrawn",
};

export function StudioFilters({
  view,
  onChange,
}: {
  view: StudioView;
  onChange: (view: StudioView, debounce?: boolean) => void;
}) {
  return (
    <div className={styles.filters}>
      <div
        role="group"
        aria-label="Filter by publication"
        className={styles.choices}
      >
        {(Object.keys(publicationFilters) as CreatorFilter[]).map((status) => (
          <button
            key={status}
            aria-pressed={status === view.status}
            onClick={() => onChange({ ...view, status })}
          >
            {publicationFilters[status]}
          </button>
        ))}
      </div>
      <label className={styles.search}>
        <svg
          aria-hidden="true"
          width="20"
          height="20"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
        >
          <circle cx="8" cy="8" r="6" />
          <path d="m12.5 12.5 5.5 5.5" />
        </svg>
        <input
          type="search"
          aria-label="Search titles"
          placeholder="Search titles"
          value={view.query}
          onChange={(e) =>
            onChange(
              { ...view, query: [...e.target.value].slice(0, 120).join("") },
              true,
            )
          }
        />
      </label>
    </div>
  );
}
