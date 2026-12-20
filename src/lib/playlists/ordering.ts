import type {
  PlaylistSelection,
  PlaylistItemPreview,
} from "@/contracts/playlist";

export function addPlaylistItem(
  items: PlaylistSelection[],
  candidate: PlaylistItemPreview,
): PlaylistSelection[] {
  if (
    items.length >= 20 ||
    items.some((item) => item.scenarioId === candidate.scenarioId)
  )
    return items;
  return [
    ...items,
    {
      scenarioId: candidate.scenarioId,
      scenarioVersion: candidate.scenarioVersion,
    },
  ];
}
export function removePlaylistItem(
  items: PlaylistSelection[],
  scenarioId: string,
): PlaylistSelection[] {
  return items.filter((item) => item.scenarioId !== scenarioId);
}
export function movePlaylistItem(
  items: PlaylistSelection[],
  scenarioId: string,
  offset: number,
): PlaylistSelection[] {
  const index = items.findIndex((item) => item.scenarioId === scenarioId),
    next = index + offset;
  if (index < 0 || !Number.isInteger(next) || next < 0 || next >= items.length)
    return items;
  const result = [...items];
  result.splice(index, 1);
  result.splice(next, 0, items[index]);
  return result;
}
export function replacePlaylistItemVersion(
  items: PlaylistSelection[],
  scenarioId: string,
  candidate: PlaylistItemPreview,
): PlaylistSelection[] {
  if (candidate.scenarioId !== scenarioId) return items;
  return items.map((item) =>
    item.scenarioId === scenarioId
      ? { scenarioId, scenarioVersion: candidate.scenarioVersion }
      : item,
  );
}
