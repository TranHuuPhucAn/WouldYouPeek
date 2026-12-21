import "server-only";
import { redirect } from "next/navigation";
import { isScenarioId } from "@/lib/scenario-id";
import { getLibraryScenario } from "@/server/library/service";
import { getPublishedPlaylist } from "@/server/playlists/service";
import { getCurrentAccount } from "./guards";
import { safeReturnTo } from "./redirects";

// Titles are optional. Use only public previews, never saved runs or drafts.
export async function publicReturnTitle(returnTo: string) {
  const [, section, item, id] = safeReturnTo(returnTo).split("/");
  if (section !== "library") return;
  try {
    if (item === "playlists" && id)
      return (await getPublishedPlaylist(id)).title;
    if (isScenarioId(item)) return (await getLibraryScenario(item)).title;
  } catch {
    // An unavailable preview must not block access to the account.
  }
}

export async function accountEntry(destination: unknown) {
  const returnTo = safeReturnTo(destination);
  if ((await getCurrentAccount())?.emailVerified) redirect(returnTo);
  return { returnTo, title: await publicReturnTitle(returnTo) };
}
