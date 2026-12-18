"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

export function PanelOptions({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const body = ref.current;
    const panel = body?.closest("section");
    if (!body || !panel || typeof ResizeObserver === "undefined") return;
    const items = Array.from(body.querySelectorAll("label, li"));
    const footer = Array.from(
      panel.querySelectorAll(
        ".decision-footer, .results-panel > .button, .scenario-information",
      ),
    );
    // The flex layout allocates the remaining space above the action and grid.
    // Release the inner scroll area when even the shortest option won't fit.
    const update = () => {
      const available =
        panel.clientHeight -
        parseFloat(getComputedStyle(panel).paddingBlockStart) -
        parseFloat(getComputedStyle(panel).paddingBlockEnd) -
        footer.reduce((total, node) => {
          const style = getComputedStyle(node);
          return (
            total +
            node.getBoundingClientRect().height +
            parseFloat(style.marginTop) +
            parseFloat(style.marginBottom)
          );
        }, 0);
      body.toggleAttribute(
        "data-scroll",
        items.some((item) => item.getBoundingClientRect().height <= available),
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(panel);
    items.forEach((item) => observer.observe(item));
    footer.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref} className="panel-options">
      {children}
    </div>
  );
}
