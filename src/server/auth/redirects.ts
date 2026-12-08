import "server-only";
import { isUuid } from "@/lib/validation";
import { getServerAppConfig } from "@/server/config";
import { isScenarioId } from "@/lib/scenario-id";

const entryPaths = new Set([
  "/",
  "/library",
  "/play",
  "/history",
  "/account",
  "/creator",
  "/creator/videos",
  "/creator/playlists",
  "/library/playlists",
  "/demo",
  "/operator/reports",
]);
function isReturnPath(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 512) return false;
  if (entryPaths.has(value)) return true;
  const parts = value.split("/");
  if (parts[0] !== "") return false;
  if (parts.length === 3 && parts[1] === "play") return isUuid(parts[2]);
  if (parts.length === 4 && parts[1] === "play" && parts[2] === "scenario")
    return isScenarioId(parts[3].replace(/\?replay=1$/, ""));
  if (parts.length === 4 && parts[1] === "operator" && parts[2] === "reports")
    return isUuid(parts[3]);
  if (parts.length === 3 && parts[1] === "library")
    return (
      !["players", "playlists"].includes(parts[2]) && isScenarioId(parts[2])
    );
  if (
    parts.length === 4 &&
    parts[1] === "library" &&
    ["players", "playlists"].includes(parts[2])
  )
    return isUuid(parts[3]);
  return (
    (parts.length === 4 || (parts.length === 5 && parts[4] === "review")) &&
    parts[1] === "creator" &&
    ["scenarios", "playlists"].includes(parts[2]) &&
    isUuid(parts[3])
  );
}
export function safeReturnTo(value: unknown, fallback = "/library"): string {
  if (isReturnPath(value)) return value;
  return isReturnPath(fallback) ? fallback : "/library";
}
export function buildAuthRedirect(
  type: "signup" | "recovery",
  returnTo?: string,
) {
  const result = new URL("/auth/confirm", getServerAppConfig().appOrigin);
  result.searchParams.set(
    "next",
    type === "recovery" ? "/reset-password" : safeReturnTo(returnTo),
  );
  return result.toString();
}
