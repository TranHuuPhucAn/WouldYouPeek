import Link from "next/link";
import type { AccountUser } from "@/contracts/auth";
import { NavigationLinks } from "./NavigationLinks";
export function SiteHeader({
  viewer,
  tutorial = false,
}: {
  viewer: AccountUser | null;
  tutorial?: boolean;
}) {
  return (
    <header className="site-header">
      <Link
        prefetch={tutorial ? false : undefined}
        className="brand"
        href="/"
        aria-label="Would You Peek home"
      >
        <span className="brand-mark" aria-hidden="true">
          +
        </span>
        <span>
          WOULD YOU <strong>PEEK?</strong>
        </span>
      </Link>
      <NavigationLinks
        tutorial={tutorial}
        signedIn={!!viewer}
        creator={viewer?.role === "creator"}
      />
    </header>
  );
}
