"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function NavigationLinks({
  signedIn,
  creator,
  tutorial = false,
}: {
  signedIn: boolean;
  creator: boolean;
  tutorial?: boolean;
}) {
  const pathname = usePathname();
  const links = [
    { href: "/", label: "Home" },
    { href: "/library", label: "Library" },
    { href: "/tutorial", label: "Tutorial" },
    ...(signedIn ? [{ href: "/history", label: "History" }] : []),
    ...(creator ? [{ href: "/creator", label: "Creator" }] : []),
    ...(signedIn ? [{ href: "/account", label: "Account" }] : []),
  ];
  return (
    <nav className="site-nav" aria-label="Main navigation">
      {links.map(({ href, label }) => {
        const NavLink = tutorial || href === "/tutorial" ? "a" : Link;
        const currentPath = tutorial ? "/tutorial" : pathname;
        const active =
          href === "/"
            ? currentPath === "/"
            : currentPath === href ||
              currentPath?.startsWith(`${href}/`) ||
              (href === "/library" && currentPath?.startsWith("/play/"));
        return (
          <NavLink
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
          >
            {label}
          </NavLink>
        );
      })}
      {!signedIn && !tutorial && (
        <>
          <Link href="/sign-in">Sign in</Link>
          <Link href="/sign-up" className="nav-accent">
            Join the lab ↗
          </Link>
        </>
      )}
    </nav>
  );
}
