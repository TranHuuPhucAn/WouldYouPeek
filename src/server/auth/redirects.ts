import "server-only";
import { getServerAppConfig } from "@/server/config";
import { safeReturnTo } from "@/lib/auth/return-to";
export { safeReturnTo };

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
