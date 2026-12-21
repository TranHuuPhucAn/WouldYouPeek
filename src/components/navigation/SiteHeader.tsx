import Link from "next/link";
import type { AccountUser } from "@/contracts/auth";
import { BrandMark } from "./BrandMark";
import { NavigationLinks } from "./NavigationLinks";
import { ScrollHeader } from "./ScrollHeader";
export function SiteHeader({
  viewer,
  tutorial = false,
}: {
  viewer: AccountUser | null;
  tutorial?: boolean;
}) {
  const BrandLink = tutorial ? "a" : Link;
  return (
    <ScrollHeader>
      <div className="site-header-inner">
        <BrandLink className="brand" href="/" aria-label="Would You Peek? home">
          <BrandMark />
          Would You Peek?
        </BrandLink>
        <NavigationLinks
          tutorial={tutorial}
          signedIn={!!viewer}
          creator={viewer?.role === "creator"}
        />
      </div>
    </ScrollHeader>
  );
}
