/** Compare validated session timestamps without discarding fractional seconds. */
export function compareSessionDates(left: string, right: string): number {
  const milliseconds = Date.parse(left) - Date.parse(right);
  if (milliseconds !== 0) return milliseconds;

  // Date.parse accounts for UTC offsets but only keeps the first three digits.
  const remainder = /:\d{2}\.\d{3}(\d+)/;
  const a = remainder.exec(left)?.[1] ?? "";
  const b = remainder.exec(right)?.[1] ?? "";
  const width = Math.max(a.length, b.length);
  const leftFraction = a.padEnd(width, "0");
  const rightFraction = b.padEnd(width, "0");
  if (leftFraction === rightFraction) return 0;
  return leftFraction < rightFraction ? -1 : 1;
}

export function hasValidSessionSummaryDates(
  createdAt: string,
  updatedAt: string,
  completedAt: string | null,
  endedAt: string | null,
): boolean {
  return (
    compareSessionDates(createdAt, updatedAt) <= 0 &&
    (endedAt === null || compareSessionDates(endedAt, updatedAt) === 0) &&
    (completedAt === null ||
      (compareSessionDates(createdAt, completedAt) <= 0 &&
        compareSessionDates(completedAt, updatedAt) <= 0))
  );
}
