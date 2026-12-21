"use server";
import { getCurrentAccount } from "@/server/auth/guards";
import { getPlayer, getPlayerCounts } from "@/server/players/service";
import { getLibrary } from "@/server/library/service";
import { listPublishedPlaylists } from "@/server/playlists/service";
import { ApiError } from "@/server/http";
import { isProgress } from "@/contracts/progress";
import { isSamplePreview } from "@/lib/sample-preview/mode";
import { SampleView } from "@/components/preview/SampleView";
import { PlayerCollection } from "@/components/library/PlayerCollection";
import { PlaylistLibrary } from "@/components/library/PlaylistLibrary";
import { ScenarioLibrary } from "@/components/library/ScenarioLibrary";

export async function loadPlayerCollection(
  id: string,
  params?: Record<string, string | string[] | undefined>,
) {
  const query = typeof params?.query === "string" ? params.query : "";
  if (isSamplePreview())
    return <SampleView view="player" id={id} query={query} />;
  let player;
  try {
    player = await getPlayer(id);
  } catch (error) {
    if (error instanceof ApiError && error.code === "INVALID_REQUEST")
      return null;
    throw error;
  }
  if (!player) return null;
  const viewer = await getCurrentAccount();
  const progress = viewer?.emailVerified
    ? isProgress(params?.progress)
      ? params.progress
      : "all"
    : undefined;
  const view = params?.view === "playlists" ? "playlists" : "scenarios";
  const filters = { playerId: player.id, progress };
  const [counts, page] = await Promise.all([
    getPlayerCounts(player.id, progress),
    view === "playlists"
      ? listPublishedPlaylists(filters)
      : getLibrary(filters),
  ]);
  if (!counts) return null;
  return (
    <PlayerCollection
      player={player}
      counts={counts}
      view={view}
      query={query}
      progress={progress}
    >
      {"playlists" in page ? (
        <PlaylistLibrary
          key={JSON.stringify([viewer?.id, player.id, progress])}
          initial={page}
          {...filters}
        />
      ) : (
        <ScenarioLibrary
          key={JSON.stringify([viewer?.id, player.id, progress])}
          initial={page}
          {...filters}
        />
      )}
    </PlayerCollection>
  );
}
