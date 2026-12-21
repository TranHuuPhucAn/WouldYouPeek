export function listRule([name, filter, ...extra], origin) {
  const match =
    /^(library-(?:players|scenarios|playlists)|creator-(?:scenarios|playlists))-(refresh|continuation)$/.exec(
      name,
    );
  if (
    !match ||
    extra.length ||
    ![undefined, "filtered", "unfiltered"].includes(filter)
  )
    return;
  return {
    endpoint: origin + "/api/" + match[1].replace("-", "/"),
    phase: match[2],
    filter,
  };
}

// Serialized into the CLI daemon. Never return query values to the launcher.
export function matchesList(request, rule) {
  if (!rule || request.method() !== "GET" || request.resourceType() !== "fetch")
    return false;
  const [endpoint, query = "", extra] = request.url().split("?");
  if (endpoint !== rule.endpoint || extra !== undefined) return false;
  const creator = endpoint.includes("/api/creator/");
  const fields = new Map();
  for (const field of query ? query.split("&") : []) {
    const [key, value, tail] = field.split("=");
    if (!value || tail !== undefined || fields.has(key)) return false;
    const allowed = {
      cursor: /^[A-Za-z0-9_-]{1,2048}$/,
      query: /^(?:[A-Za-z0-9*._+-]|%[0-9a-fA-F]{2})+$/,
      ...(creator
        ? { status: /^(all|unpublished|published|withdrawn)$/ }
        : {
            progress: /^(all|unplayed|in-progress|completed)$/,
            ...(endpoint.endsWith("/players")
              ? { rows: /^1$/ }
              : { playerId: /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i }),
          }),
    };
    if (!Object.hasOwn(allowed, key) || !allowed[key].test(value)) return false;
    fields.set(key, value);
  }
  if (creator && !fields.has("status")) return false;
  if (fields.has("cursor") !== (rule.phase === "continuation")) return false;
  const filtered =
    fields.has("query") ||
    (fields.get("status") ?? fields.get("progress") ?? "all") !== "all";
  return !rule.filter || filtered === (rule.filter === "filtered");
}
