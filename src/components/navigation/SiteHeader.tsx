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
  const BrandLink = tutorial ? "a" : Link;
  return (
    <header className="site-header">
      <BrandLink className="brand" href="/" aria-label="Would You Peek home">
        <span className="brand-mark" aria-hidden="true">
          +
        </span>
        <span>
          WOULD YOU <strong>PEEK?</strong>
        </span>
      </BrandLink>
      <NavigationLinks
        tutorial={tutorial}
        signedIn={!!viewer}
        creator={viewer?.role === "creator"}
      />
    </header>
  );
}
