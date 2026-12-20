"use client";
import Link from "next/link";
import { safeReturnTo } from "@/lib/auth/return-to";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const accountPages = new Set([
  "/sign-in",
  "/sign-up",
  "/check-email",
  "/auth/confirm-email",
  "/auth/error",
]);

type GuestLinkProps = {
  href: "/sign-in" | "/sign-up";
  className?: string;
  children: React.ReactNode;
  "aria-current"?: "page";
};

// Only read query parameters on request-rendered account pages.
function AccountPageLink({ href, ...props }: GuestLinkProps) {
  const confirm = usePathname() === "/auth/confirm-email";
  const values = useSearchParams()?.getAll(confirm ? "next" : "returnTo") ?? [];
  const destination = safeReturnTo(values.length === 1 ? values[0] : undefined);
  return (
    <Link
      href={href + "?returnTo=" + encodeURIComponent(destination)}
      {...props}
    />
  );
}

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
  const [open, setOpen] = useState(false);
  // Keep the account link before Menu on phones and after the destinations on desktop.
  const [compact, setCompact] = useState(true);
  useEffect(() => {
    const query = window.matchMedia?.("(max-width: 54em)");
    function update() {
      setCompact(query?.matches ?? false);
      if (!query?.matches) setOpen(false);
    }
    update();
    query?.addEventListener("change", update);
    return () => query?.removeEventListener("change", update);
  }, []);
  const trigger = useRef<HTMLButtonElement>(null);
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    function dismissOutside(event: Event) {
      if (event.target instanceof Node && !nav.current?.contains(event.target))
        setOpen(false);
    }
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("focusin", dismissOutside);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("focusin", dismissOutside);
    };
  }, [open]);
  const currentPath = tutorial ? "/tutorial" : pathname;
  const GuestLink =
    pathname && accountPages.has(pathname) ? AccountPageLink : Link;
  const AccountLink = tutorial ? "a" : Link;
  const account = signedIn ? (
    <AccountLink
      href="/account"
      aria-current={
        currentPath === "/account" || currentPath?.startsWith("/account/")
          ? "page"
          : undefined
      }
    >
      Account
    </AccountLink>
  ) : (
    !tutorial && (
      <GuestLink
        href="/sign-in"
        aria-current={pathname === "/sign-in" ? "page" : undefined}
      >
        Sign in
      </GuestLink>
    )
  );
  const links = [
    { href: "/", label: "Home" },
    { href: "/library", label: "Library" },
    { href: "/tutorial", label: "Tutorial" },
    ...(signedIn ? [{ href: "/history", label: "History" }] : []),
    ...(creator ? [{ href: "/creator", label: "Creator" }] : []),
  ];
  return (
    <nav
      ref={nav}
      className="site-nav"
      aria-label="Main navigation"
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("a"))
          setOpen(false);
      }}
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      {compact && account}
      <button
        type="button"
        className="nav-trigger"
        ref={trigger}
        aria-label="Menu"
        aria-expanded={open}
        aria-controls="nav-panel"
        onClick={(event) => {
          // Keep the header's focus protection on browsers that don't focus taps.
          event.currentTarget.focus({ preventScroll: true });
          setOpen(!open);
        }}
      >
        <svg
          aria-hidden="true"
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
        >
          <path d={open ? "m6 6 12 12M6 18 18 6" : "M3 8h18M3 16h18"} />
        </svg>
      </button>
      <div className="nav-panel" id="nav-panel">
        <div className="nav-primary">
          {links.map(({ href, label }) => {
            const NavLink = tutorial || href === "/tutorial" ? "a" : Link;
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
        </div>
        {!compact && account}
        {!signedIn && !tutorial && (
          <GuestLink
            href="/sign-up"
            className="nav-accent"
            aria-current={pathname === "/sign-up" ? "page" : undefined}
          >
            Create account
            <svg
              aria-hidden="true"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
            >
              <path d="M5 19 19 5M6 5h13v13" />
            </svg>
          </GuestLink>
        )}
      </div>
    </nav>
  );
}
