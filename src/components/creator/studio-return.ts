import { publicationFilters, type StudioView } from "./StudioFilters";

export type StudioReturn = {
  view: StudioView;
  pages: number;
  linkId: string;
  scrollY: number;
};

// Re-read the saved drafts on return. Only the navigation context stays in
// this tab, including which action to focus after rebuilding the list.
export function readStudioReturn(key: string): StudioReturn | undefined {
  try {
    const point = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (
      point &&
      Object.hasOwn(publicationFilters, point.view.status) &&
      typeof point.view.query === "string" &&
      point.view.query.length <= 240 &&
      Number.isSafeInteger(point.pages) &&
      point.pages > 0 &&
      typeof point.linkId === "string" &&
      point.linkId.startsWith("studio-") &&
      Number.isFinite(point.scrollY)
    )
      return point;
  } catch {
    // Opening Studio also works with storage blocked.
  }
}

export function saveStudioReturn(key: string, point?: StudioReturn) {
  try {
    if (point) sessionStorage.setItem(key, JSON.stringify(point));
    else sessionStorage.removeItem(key);
  } catch {
    // Navigation must still proceed if storage is full or blocked.
  }
}
