export function confirmationLink(link, origin, kind, destination, token) {
  if (!URL.canParse(link)) return;
  const url = new URL(link);
  const query = url.searchParams;
  if (
    url.origin === origin && !url.username && !url.password && !url.hash &&
    url.pathname === "/auth/confirm" && query.size === 3 &&
    query.get("type") === kind &&
    /^[a-zA-Z0-9_-]{20,512}$/.test(query.get("token_hash") ?? "") &&
    (!token || query.get("token_hash") === token) &&
    query.has("next") && (!destination || query.get("next") === destination)
  ) return url;
}
