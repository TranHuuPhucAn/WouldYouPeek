import "server-only";
import type { HomePlayerCard, HomeScenarioCard } from "@/contracts/home";
import type { LibraryScenarioPreview } from "@/contracts/library";
import { TENZ_PLAYER_ID, type PlayerGroup } from "@/contracts/player";

// The editorial line is approved only for this specific publication.
function isCuratedSmokeContest(preview: LibraryScenarioPreview) {
  return (
    preview.id === "bind-clove-smoke-contest" &&
    preview.contentVersion === "vod-1" &&
    preview.publishedAt === null &&
    preview.editorialOrigin === "curated" &&
    preview.provenance === "ai" &&
    preview.title === "Contest the smoke at 35 HP" &&
    preview.topic === "Risk while disadvantaged" &&
    preview.player.id === TENZ_PLAYER_ID &&
    preview.player.displayName === "TenZ" &&
    preview.source?.map === "Bind" &&
    preview.source.agent === "Clove"
  );
}

/** Home never needs the preview's setup media or source identifiers. */
export function toHomeScenarioCard(
  preview: LibraryScenarioPreview,
): HomeScenarioCard {
  return {
    id: preview.id,
    title: preview.title,
    topic: preview.topic,
    ...(isCuratedSmokeContest(preview) && {
      editorialPrompt:
        "At 35 HP and down a player, how do you contest this smoked approach?",
    }),
    player: { id: preview.player.id, displayName: preview.player.displayName },
    map: preview.source?.map ?? null,
    agent: preview.source?.agent ?? null,
    editorialOrigin: preview.editorialOrigin,
    provenance: preview.provenance,
    publishedAt: preview.publishedAt,
  };
}

export function toHomePlayerCard(group: PlayerGroup): HomePlayerCard {
  return {
    player: { id: group.player.id, displayName: group.player.displayName },
    scenarioCount: group.scenarioCount,
  };
}
