import { NextResponse, type NextRequest } from "next/server";
import { refreshAuthSession } from "@/lib/supabase/proxy";
import { isSamplePreview } from "@/lib/sample-preview/mode";

export async function proxy(request: NextRequest) {
  if (!isSamplePreview()) return refreshAuthSession(request);
  const path = request.nextUrl.pathname;
  // Sample identities exist only in the page UI. No preview command reaches a live backend.
  if (path.startsWith("/api/") || !["GET", "HEAD"].includes(request.method)) {
    return NextResponse.json(
      {
        error: {
          code: "INVALID_REQUEST",
          message: "This operation requires a connected deployment.",
        },
      },
      { status: 404 },
    );
  }
  if (
    /^\/(?:creator\/(?:playlists|videos)|library\/playlists|operator|auth|sign-in|sign-up|check-email|forgot-password|reset-password)(?:\/|$)/.test(
      path,
    )
  ) {
    return NextResponse.rewrite(new URL("/sample-unavailable", request.url));
  }
  return NextResponse.next();
}
export const config = {
  matcher: [
    "/((?!tutorial/?$|(?:_next/data/[^/]+/)?tutorial\\.json$|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
