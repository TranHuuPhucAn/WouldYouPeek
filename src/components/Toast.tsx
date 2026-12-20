"use client";

import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import styles from "./Toast.module.css";

export function ToastRegion() {
  return <div id="notifications" className={styles.region} />;
}

export function Toast({
  message,
  children,
  onDismiss,
  returnFocus,
}: {
  message: string;
  children?: ReactNode;
  onDismiss?: () => void;
  returnFocus?: () => void;
}) {
  const [dismissed, setDismissed] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const duration = children ? 10000 : 6000;
  const expire = useEffectEvent(() => {
    setDismissed(true);
    onDismiss?.();
  });
  useEffect(() => setAnnouncement(message), [message]);
  useEffect(() => {
    if (dismissed || hovered || focused) return;
    const timer = window.setTimeout(expire, duration);
    return () => window.clearTimeout(timer);
  }, [dismissed, hovered, focused, duration]);

  if (dismissed) return null;
  const region =
    typeof document !== "undefined" && document.getElementById("notifications");
  const content = (
    <div
      className={`product ${styles.toast}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <span role="status">{announcement}</span>
      {children}
      <button
        className={styles.dismiss}
        type="button"
        aria-label="Dismiss notification"
        onClick={() => {
          setDismissed(true);
          onDismiss?.();
          returnFocus?.();
        }}
      >
        ×
      </button>
    </div>
  );
  return region ? createPortal(content, region) : content;
}
