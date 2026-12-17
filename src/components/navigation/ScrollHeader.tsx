"use client";

import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, type ReactNode } from "react";

export function ScrollHeader({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const pathname = usePathname();

  useLayoutEffect(() => {
    const header = ref.current!;
    const root = document.documentElement;
    function measure() {
      root.style.setProperty("--header-height", header.offsetHeight + "px");
    }
    measure();
    const resize =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(measure)
        : null;
    resize?.observe(header);
    header.removeAttribute("data-hidden");
    header.removeAttribute("data-collapsed");

    let previous = window.scrollY;
    let distance = 0;
    let userScrolling = false;

    // Only measure document travel initiated by the reader. Focus, playback
    // and layout can all move the viewport without a scroll gesture.
    function begin() {
      userScrolling = true;
    }
    function end() {
      userScrolling = false;
    }
    function keyboard(event: KeyboardEvent) {
      if (
        [
          "ArrowUp",
          "ArrowDown",
          "PageUp",
          "PageDown",
          "Home",
          "End",
          " ",
        ].includes(event.key)
      )
        begin();
      else end();
    }
    function scroll() {
      const y = Math.max(0, window.scrollY);

      const delta = y - previous;
      previous = y;
      if (!userScrolling || delta === 0) return;
      distance = distance * delta < 0 ? delta : distance + delta;
      if (distance >= 10 && !header.matches(":focus-within")) {
        header.setAttribute("data-hidden", "");
        // Release the initial layout space only while it's still onscreen.
        // A reveal over the reading position must not reinsert that space.
        if (y < header.offsetHeight) header.setAttribute("data-collapsed", "");
      } else if (distance <= -5) {
        header.removeAttribute("data-hidden");
      }
      if (y === 0 && !header.hasAttribute("data-hidden"))
        header.removeAttribute("data-collapsed");
    }

    const controller = new AbortController();
    const options = { passive: true, signal: controller.signal };
    window.addEventListener("wheel", begin, options);
    window.addEventListener("touchmove", begin, options);
    window.addEventListener("keydown", keyboard, options);
    window.addEventListener("focusin", end, options);
    window.addEventListener("scroll", scroll, options);
    window.addEventListener("scrollend", end, options);
    return () => {
      controller.abort();
      resize?.disconnect();
      root.style.removeProperty("--header-height");
    };
  }, [pathname]);

  return (
    <header ref={ref} className="site-header">
      {children}
    </header>
  );
}
