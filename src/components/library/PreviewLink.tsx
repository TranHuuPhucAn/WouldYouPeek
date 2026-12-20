"use client";
import { createContext, useContext, type ComponentProps } from "react";

import { PlayerFilters, type Filters } from "./PlayerNavigation";
export const OpenPreview = createContext<
  ((href: string, filters: Filters) => void) | null
>(null);

// Keep a real URL for copying, opening a new tab and pre-hydration clicks.
export function PreviewLink({
  href,
  ...props
}: ComponentProps<"a"> & { href: string }) {
  const open = useContext(OpenPreview);
  const filters = useContext(PlayerFilters);
  return (
    <a
      {...props}
      href={href}
      aria-haspopup="dialog"
      onClick={(event) => {
        if (
          event.button ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        if (props["aria-disabled"]) {
          event.preventDefault();
          return;
        }
        if (!open) return;
        event.preventDefault();
        event.currentTarget.focus({ preventScroll: true });
        open(href, filters);
      }}
    />
  );
}
