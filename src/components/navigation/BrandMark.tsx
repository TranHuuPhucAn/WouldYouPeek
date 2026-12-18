export function BrandMark({ size = 29 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      stroke="var(--coral)"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path
        d="M3 11V4h7m12 0h7v7M3 21v7h7m12 0h7v-7M16 9v14M9 16h14"
        strokeWidth="2.5"
      />
    </svg>
  );
}
