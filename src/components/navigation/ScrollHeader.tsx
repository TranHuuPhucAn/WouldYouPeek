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
    let expiry: number;

    // Only measure document travel initiated by the reader. Focus, playback
    // and layout can all move the viewport without a scroll gesture.
    function trackGesture() {
      // At a boundary or inside a nested scroller the document may never
      // receive scrollend. Expire the input without resetting travel.
      window.clearTimeout(expiry);
      expiry = window.setTimeout(stopTracking, 150);
      userScrolling = true;
    }
    function stopTracking() {
      window.clearTimeout(expiry);
      userScrolling = false;
    }
    function keyboard(event: KeyboardEvent) {
      if (
        !event.defaultPrevented &&
        !(
          event.target instanceof HTMLElement &&
          event.target.matches("input, textarea, select, [contenteditable]")
        ) &&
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
        trackGesture();
      else stopTracking();
    }
    function scroll() {
      const y = Math.max(0, window.scrollY);

      const delta = y - previous;
      previous = y;
      if (!userScrolling || delta === 0) return;
      trackGesture();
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
    window.addEventListener(
      "pointerdown",
      (event) => {
        if (event.clientX >= root.clientWidth) trackGesture();
        else stopTracking();
      },
      options,
    );
    window.addEventListener("wheel", trackGesture, options);
    window.addEventListener("touchmove", trackGesture, options);
    window.addEventListener("keydown", keyboard, options);
    window.addEventListener("focusin", stopTracking, options);
    window.addEventListener("scroll", scroll, options);
    window.addEventListener("scrollend", stopTracking, options);
    return () => {
      stopTracking();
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
