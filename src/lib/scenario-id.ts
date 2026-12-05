import { isUuid } from "@/lib/validation";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)+$/;

/** Scenario IDs include original editorial slugs; other record IDs remain UUIDs. */
export function isScenarioId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 100 &&
    (isUuid(value) || SLUG.test(value))
  );
}

export function normalizeScenarioId(value: string): string {
  if (!isScenarioId(value)) throw new Error("Invalid scenario identifier.");
  return isUuid(value) ? value.toLowerCase() : value;
}
