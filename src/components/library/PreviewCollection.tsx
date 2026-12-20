"use client";

import { useEffect, useState, type ReactNode } from "react";
import { PreviewDismiss, PreviewPanel } from "./PreviewPanel";
import { PreviewLoading } from "./CollectionLoading";

import { OpenPreview } from "./PreviewLink";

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
    <OpenPreview.Provider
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
    </OpenPreview.Provider>
  );
}

function CollectionPreview({ path }: { path: string }) {
  const [content, setContent] = useState<ReactNode>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true;
    import("@/app/library/preview-action")
      .then(({ loadScenarioPreview, loadPlaylistPreview }) =>
        path.startsWith("/library/playlists/")
          ? loadPlaylistPreview(path.slice("/library/playlists/".length))
          : loadScenarioPreview(path.slice("/library/".length)),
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
              className="primary-action"
              onClick={() => {
                setContent(undefined);
                setRetry(retry + 1);
              }}
            >
              Retry preview
            </button>
          </>
        ) : (
          <PreviewLoading />
        )}
      </PreviewPanel>
    )
  );
}
