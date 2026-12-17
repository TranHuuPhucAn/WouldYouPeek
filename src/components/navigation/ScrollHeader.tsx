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
    let dismissTimer: number | undefined;
    let hiddenByScroll = false;
    let hovering = header.matches(":hover");

    function updateVisibility() {
      const hide = hiddenByScroll && !hovering && dismissTimer === undefined;
      header.toggleAttribute("data-hidden", hide);
      // Release the initial layout space only while it's still onscreen.
      // A reveal over the reading position must not reinsert that space.
      if (hide && window.scrollY < header.offsetHeight)
        header.setAttribute("data-collapsed", "");
    }

    function cancelDismissal() {
      window.clearTimeout(dismissTimer);
      dismissTimer = undefined;
      updateVisibility();
    }

    function leave() {
      if (!hovering) return;
      hovering = false;
      if (!hiddenByScroll) return;
      dismissTimer = window.setTimeout(() => {
        dismissTimer = undefined;
        updateVisibility();
      }, 200);
    }

    function pointer(event: PointerEvent) {
      if (event.pointerType !== "mouse") return;
      // Use the full destination height even while the links slide in.
      const hidden =
        header.hasAttribute("data-hidden") && !header.matches(":focus-within");
      if (event.clientY >= (hidden ? 12 : header.offsetHeight)) return leave();
      if (hovering) return;
      hovering = true;
      cancelDismissal();
    }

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
        hiddenByScroll = true;
        updateVisibility();
      } else if (distance <= -5) {
        hiddenByScroll = false;
        cancelDismissal();
      }
      if (y === 0 && !header.hasAttribute("data-hidden"))
        header.removeAttribute("data-collapsed");
    }

    const controller = new AbortController();
    const options = { passive: true, signal: controller.signal };
    window.addEventListener("pointermove", pointer, options);
    root.addEventListener("pointerleave", leave, options);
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
      window.clearTimeout(dismissTimer);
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
