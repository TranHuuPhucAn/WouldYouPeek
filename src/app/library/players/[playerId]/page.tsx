import { PreviewCollection } from "@/components/library/PreviewCollection";
import { isSamplePreview } from "@/lib/sample-preview/mode";
import { loadPlayerCollection } from "../../player-action";
import { notFound } from "next/navigation";
import { getPlayer } from "@/server/players/service";
import {
  getPublicPageMetadata,
  getUnavailableMetadata,
} from "@/server/metadata";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ playerId: string }>;
}) {
  const { playerId } = await params;
  if (isSamplePreview())
    return { title: "Sample Library", robots: { index: false, follow: false } };
  try {
    const player = await getPlayer(playerId);
    return player
      ? getPublicPageMetadata({
          title: `${player.displayName} scenarios and playlists`,
          path: `/library/players/${player.id}`,
        })
      : getUnavailableMetadata("Player unavailable");
  } catch {
    return getUnavailableMetadata("Player unavailable");
  }
}

export default async function PlayerPage({
  params,
  searchParams,
}: {
  params: Promise<{ playerId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { playerId } = await params;
  const collection = await loadPlayerCollection(playerId, await searchParams);
  if (!collection) notFound();
  return <PreviewCollection>{collection}</PreviewCollection>;
}
