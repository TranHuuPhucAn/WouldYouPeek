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
    let hidden = false;
    let scenarioStarted = false;
    let hovering = header.matches(":hover");

    function updateVisibility() {
      const hide = hidden && !hovering && dismissTimer === undefined;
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

    function startScenario() {
      stopTracking();
      distance = 0;
      scenarioStarted = true;
      hovering = false;
      hidden = true;
      header.setAttribute("data-collapsed", "");
      cancelDismissal();
    }

    function restoreNavigation() {
      stopTracking();
      distance = 0;
      scenarioStarted = false;
      hidden = false;
      header.removeAttribute("data-collapsed");
      cancelDismissal();
    }

    function leave() {
      if (!hovering) return;
      hovering = false;
      if (!hidden) return;
      dismissTimer = window.setTimeout(() => {
        dismissTimer = undefined;
        updateVisibility();
      }, 200);
    }

    function pointer(event: PointerEvent) {
      if (event.pointerType !== "mouse") return;
      // Use the full destination height even while the links slide in.
      const offscreen =
        header.hasAttribute("data-hidden") && !header.matches(":focus-within");
      if (event.clientY >= (offscreen ? 12 : header.offsetHeight))
        return leave();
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
    function movement(delta: number) {
      distance = distance * delta < 0 ? delta : distance + delta;
      if (distance >= 10 && !header.matches(":focus-within")) {
        hidden = true;
        updateVisibility();
      } else if (distance <= -5) {
        hidden = false;
        cancelDismissal();
      }
    }

    // At the top there is no scroll event to measure. Count upward intent
    // here only, so ordinary scrolling still counts document travel once.
    function gesture(delta: number) {
      trackGesture();
      if (window.scrollY > 0) return;
      if (delta < 0) movement(delta);
      else if (delta > 0) distance = 0;
    }
    let touchY: number | undefined;
    function scroll() {
      const y = Math.max(0, window.scrollY);

      const delta = y - previous;
      previous = y;
      if (!userScrolling || delta === 0) return;
      trackGesture();
      movement(delta);
      if (!scenarioStarted && y === 0 && !header.hasAttribute("data-hidden"))
        header.removeAttribute("data-collapsed");
    }

    const controller = new AbortController();
    const options = { passive: true, signal: controller.signal };
    window.addEventListener("wyp:scenario-start", startScenario, options);
    window.addEventListener(
      "wyp:scenario-interrupted",
      restoreNavigation,
      options,
    );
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
    window.addEventListener(
      "wheel",
      (event) => {
        if (!event.ctrlKey) gesture(event.deltaY);
      },
      options,
    );
    window.addEventListener(
      "touchstart",
      (event) => {
        touchY =
          event.touches.length === 1 ? event.touches[0].clientY : undefined;
      },
      options,
    );
    window.addEventListener(
      "touchmove",
      (event) => {
        if (touchY === undefined || event.touches.length !== 1) return;
        const y = event.touches[0].clientY;
        gesture(touchY - y);
        touchY = y;
      },
      options,
    );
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
    <header ref={ref} className="site-header product">
      {children}
    </header>
  );
}
