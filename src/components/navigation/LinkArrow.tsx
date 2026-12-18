import styles from "./LinkArrow.module.css";

export function LinkArrow({
  diagonal = false,
  animated = false,
  size = 18,
}: {
  diagonal?: boolean;
  animated?: boolean;
  size?: number;
}) {
  return (
    <svg
      aria-hidden="true"
      className={animated ? styles.animated : undefined}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={diagonal ? "M5 19 19 5M6 5h13v13" : "M4 12h16m-7-7 7 7-7 7"} />
    </svg>
  );
}
