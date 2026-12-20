export const progressLabels = {
  all: "All",
  unplayed: "Unplayed",
  "in-progress": "In progress",
  completed: "Completed",
} as const;
export type Progress = keyof typeof progressLabels;
export function isProgress(value: unknown): value is Progress {
  return typeof value === "string" && Object.hasOwn(progressLabels, value);
}

export function libraryHref(base: string, query: string, progress?: Progress) {
  const params = [
    query && `query=${encodeURIComponent(query)}`,
    progress && progress !== "all" && `progress=${progress}`,
  ].filter(Boolean);
  return params.length ? `${base}?${params.join("&")}` : base;
}

// This field belongs only to a personalised list entry, never a public preview.
export type CardProgress = { progress?: "in-progress" | "completed" };

export function playerHref(
  id: string,
  view: "scenarios" | "playlists",
  query = "",
  progress?: Progress,
) {
  const path = libraryHref(`/library/players/${id}`, query, progress);
  return view === "scenarios"
    ? path
    : path + (path.includes("?") ? "&" : "?") + "view=playlists";
}
