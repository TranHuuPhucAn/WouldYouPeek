const pagePattern = /^\/(?:[\w-]+|\[\w+\])(?:\/(?:[\w-]+|\[\w+\]))*$/;

export function parseTicketPages(markdown) {
  const fields = [
    ...markdown.matchAll(
      /^\*\*Pages for testing(?::\*\*|\*\*:)\s*([^\r\n]+)$/gm,
    ),
  ];
  if (fields.length !== 1)
    throw new Error("Ticket needs one Pages for testing field.");
  const pages = fields[0][1].split(",").map((path) => path.trim());
  if (pages.some((path) => path !== "/" && !pagePattern.test(path)))
    throw new Error(
      "Expected comma-separated local page paths or [parameter] routes.",
    );
  return pages;
}

export function matchesPage(pages, routes, path) {
  if (pages.includes(path)) return true;
  const match = routes.find(({ regex }) => new RegExp(regex).test(path));
  return Boolean(match && pages.includes(match.page));
}

export function allowsActionRedirect(
  { pages, routes, appOrigin },
  requestPath,
  redirect,
) {
  try {
    const target = new URL(
      redirect.split(";")[0],
      new URL(requestPath, appOrigin),
    );
    return (
      target.origin === appOrigin &&
      !target.username &&
      !target.password &&
      matchesPage(pages, routes, target.pathname)
    );
  } catch {
    return false;
  }
}

// Keep in sync with the Next proxy. The container receives only this directory.
export const sampleRewrite = /^\/(?:creator\/(?:playlists|videos)|library\/playlists|operator|auth|sign-in|sign-up|check-email|forgot-password|reset-password)(?:\/|$)/;

export function allowsRequest(
  { pages, routes, appOrigin, apiOrigin },
  { url, headers, method },
) {
  if (!url.startsWith("/") || url.startsWith("//")) return false;
  const rawPath = url.split("?")[0];
  if (/%(?:2e|2f|5c|25)|\\|\/\.{1,2}(?:\/|$)/i.test(rawPath)) return false;
  const { pathname } = new URL(url, appOrigin);
  const destination = headers["sec-fetch-dest"];
  const read = method === "GET" || method === "HEAD";
  let referrer;
  try {
    referrer = new URL(headers.referer);
  } catch {
    /* Direct navigation. */
  }
  const fromPage =
    referrer?.origin === appOrigin &&
    matchesPage(pages, routes, referrer.pathname);
  if (!apiOrigin) {
    if (!read || pathname.startsWith("/api/")) return false;
    // The sample proxy serves this destination within the original response.
    if (sampleRewrite.test(pathname)
        && !pages.includes("/sample-unavailable")) return false;
  } else if (headers.host === new URL(apiOrigin).host) {
    return (
      (headers.origin === appOrigin || referrer?.origin === appOrigin) &&
      ["empty", "video", "audio", "image"].includes(destination) &&
      /^\/(?:auth|storage)\/v1\//.test(pathname)
    );
  }
  if (headers.host !== new URL(appOrigin).host) return false;
  if (matchesPage(pages, routes, pathname))
    return (
      (read || method === "POST") &&
      ["document", "iframe", "empty"].includes(destination)
    );
  if (pathname.startsWith("/_next/static/"))
    return (
      read &&
      ["script", "style", "font", "image", "empty"].includes(destination)
    );
  // An allowed auth page can deliberately omit Referer. Firefox still supplies
  // fetch metadata that distinguishes same-origin API calls from navigation.
  if (pathname.startsWith("/api/"))
    return (
      destination === "empty" &&
      (fromPage ||
        (!headers.referer && headers["sec-fetch-site"] === "same-origin"))
    );
  if (!fromPage) return false;
  return (
    read &&
    ["image", "video", "audio", "font"].includes(destination) &&
    /\.(?:png|ico|jpe?g|svg|webp|avif|woff2?|mp4|webm)$/i.test(pathname)
  );
}
