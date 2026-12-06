import type { SessionSummary } from "@/contracts/session";

export function hasValidScenarioCount(
  total: number,
  { target, playlist }: Pick<SessionSummary, "target" | "playlist">,
): boolean {
  if (total < 1 || total > 100) return false;
  if (target.kind === "scenario") return total === 1;
  if (target.kind === "playlist")
    return total <= 20 && !!playlist && playlist.players.length <= total;
  return true;
}
