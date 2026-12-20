import { progressLabels, type CardProgress } from "@/contracts/progress";
import styles from "./LibraryView.module.css";

export function ProgressBadge({ id, progress }: CardProgress & { id: string }) {
  if (!progress) return null;
  return (
    <span className={styles.badge} id={id}>
      <svg
        width="16"
        height="16"
        viewBox="0 0 20 20"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="10" cy="10" r="8" />
        <path d={progress === "completed" ? "M6 10l3 3 5-6" : "M10 5v5l3 2"} />
      </svg>
      {progressLabels[progress]}
    </span>
  );
}
