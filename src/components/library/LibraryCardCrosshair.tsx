import styles from "./LibraryCard.module.css";

export function LibraryCardCrosshair() {
  return (
    <svg
      className={styles.mark}
      viewBox="-68 -68 136 136"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M-68 0H-9 M9 0H68 M0 -68V-9 M0 9V68" strokeWidth="3" />
      <rect x="-9" y="-9" width="18" height="18" strokeWidth="2" />
    </svg>
  );
}
