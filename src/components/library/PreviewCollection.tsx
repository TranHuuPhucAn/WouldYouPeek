"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { PreviewDismiss, PreviewPanel } from "./PreviewPanel";

const Open = createContext<((href: string) => void) | null>(null);

// Keep a real URL for copying, opening a new tab and pre-hydration clicks.
export function PreviewLink({
  href,
  ...props
}: ComponentProps<"a"> & { href: string }) {
  const open = useContext(Open);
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
        open(href);
      }}
    />
  );
}

// Native history preserves the mounted rows, their loaded pages and both scroll
// axes. A hard navigation always goes through the public item page instead.
export function PreviewCollection({ children }: { children: ReactNode }) {
  const [path, setPath] = useState<string | null>(null);
  useEffect(() => {
    function sync() {
      setPath(history.state?.collectionPreview ? location.pathname : null);
    }
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  return (
    <Open.Provider
      value={(href) => {
        history.pushState({ collectionPreview: true }, "", href);
        setPath(href);
      }}
    >
      {children}
      {path && (
        <PreviewDismiss.Provider value={() => history.back()}>
          <CollectionPreview key={path} path={path} />
        </PreviewDismiss.Provider>
      )}
    </Open.Provider>
  );
}

function CollectionPreview({ path }: { path: string }) {
  const [content, setContent] = useState<ReactNode>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true;
    import("@/app/library/preview-action")
      .then(({ loadScenarioPreview }) =>
        loadScenarioPreview(path.slice("/library/".length)),
      )
      .then((panel) => {
        if (current) setContent(panel);
      })
      .catch(() => {
        if (current) setContent(null);
      });
    return () => {
      current = false;
    };
  }, [path, retry]);
  return (
    content ?? (
      <PreviewPanel label="Opening preview" fallback="/library">
        {content === null ? (
          <>
            <p role="alert">This preview couldn’t load.</p>
            <button
              type="button"
              className="secondary-action"
              onClick={() => {
                setContent(undefined);
                setRetry(retry + 1);
              }}
            >
              Retry preview
            </button>
          </>
        ) : (
          <p role="status">Loading preview…</p>
        )}
      </PreviewPanel>
    )
  );
}
