"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

export function PanelOptions({
  children,
  footer,
}: {
  children: ReactNode;
  footer: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const body = ref.current;
    const panel = body?.closest("section");
    const actions = footerRef.current;
    if (!actions || !body || !panel || typeof ResizeObserver === "undefined")
      return;
    const items = Array.from(body.querySelectorAll("label, li"));
    // The flex layout allocates the remaining space above the action and grid.
    // Release the inner scroll area when even the shortest option won't fit.
    const update = () => {
      const available =
        panel.clientHeight -
        parseFloat(getComputedStyle(panel).paddingBlockStart) -
        parseFloat(getComputedStyle(panel).paddingBlockEnd) -
        actions.getBoundingClientRect().height;
      body.toggleAttribute(
        "data-scroll",
        items.some((item) => item.getBoundingClientRect().height <= available),
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(panel);
    items.forEach((item) => observer.observe(item));
    observer.observe(actions);
    return () => observer.disconnect();
  }, []);
  return (
    <>
      <div ref={ref} className="panel-options">
        {children}
      </div>
      <div ref={footerRef} className="panel-footer">
        {footer}
      </div>
    </>
  );
}
