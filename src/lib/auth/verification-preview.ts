import { isScenarioId } from "@/lib/scenario-id";
import { isUuid } from "@/lib/validation";

export const confirmationPage = "/auth/confirm-email";
// Reuse the previous key so only the most recent selection wins.
export const verificationPreviewCookie = (viewerId: string) =>
  `wyp-verify-scenario-${viewerId}`;

export function verificationPreviewPath(item: string) {
  const playlists = "playlists/";
  if (
    (item.startsWith(playlists) && isUuid(item.slice(playlists.length))) ||
    isScenarioId(item)
  )
    return `/library/${item}`;
}

/** An already-issued signup email may point to a different preview. */
export function rememberVerificationPreview(
  viewerId: string,
  returnTo: string,
) {
  const item = returnTo.slice("/library/".length);
  if (verificationPreviewPath(item) !== returnTo) return;
  try {
    document.cookie = `${verificationPreviewCookie(viewerId)}=${item}; Path=${confirmationPage}; Max-Age=3600; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
  } catch {
    // The verification form can still send an email carrying this destination.
  }
}
