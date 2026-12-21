"use client";
import { createContext, useContext, type ComponentProps } from "react";

import type { Progress } from "@/contracts/progress";

// Shared cards also render in the Pages Router tutorial. Keep their context
// independent of the App Router's server actions.
export type Filters = {
  query?: string;
  progress?: Progress;
};
export const PlayerFilters = createContext<Filters>({});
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
