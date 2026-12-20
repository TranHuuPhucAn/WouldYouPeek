"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { PreviewDismiss, PreviewPanel } from "./PreviewPanel";
import { PreviewLoading } from "./CollectionLoading";

import { SampleView } from "@/components/preview/SampleView";
import { usesSampleData } from "@/lib/client/sample-request";
import { PlayerFilters, type Filters } from "./PlayerNavigation";
import { OpenPreview } from "./PreviewLink";

// Native history preserves the mounted rows, their loaded pages and both scroll
// axes. A hard navigation always goes through the public item page instead.
export function PreviewCollection({ children }: { children: ReactNode }) {
  const [preview, setPreview] = useState<{
    path: string;
    filters: Filters;
  } | null>(null);
  // The loading dialog can be replaced by a server-rendered panel. Keep
  // the original opener across that handoff and the browser's Back event.
  const opener = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!preview && opener.current?.isConnected)
      opener.current.focus({ preventScroll: true });
  }, [preview]);
  useEffect(() => {
    function sync() {
      setPreview(history.state?.collectionPreview ?? null);
    }
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  return (
    <OpenPreview.Provider
      value={(path, filters) => {
        opener.current =
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        const entry = { path, filters };
        history.pushState({ collectionPreview: entry }, "", path);
        setPreview(entry);
      }}
    >
      {children}
      {preview && (
        <PreviewDismiss.Provider value={() => history.back()}>
          <PlayerFilters.Provider value={preview.filters}>
            <CollectionPreview key={preview.path} path={preview.path} />
          </PlayerFilters.Provider>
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
    if (usesSampleData()) {
      setContent(
        <SampleView view="scenario" id={path.slice("/library/".length)} />,
      );
      return;
    }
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
