"use client";

import { SampleView } from "@/components/preview/SampleView";
import { usesSampleData } from "@/lib/client/sample-request";
import Link from "next/link";
import { Recovery } from "@/components/Recovery";
import { CollectionLoading } from "./CollectionLoading";
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { playerHref, type Progress } from "@/contracts/progress";
import styles from "./LibraryView.module.css";

import { PlayerFilters } from "./PreviewLink";

const Navigation = createContext<{
  open: (href: string, opener: HTMLAnchorElement) => void;
  origin: string;
} | null>(null);

export function PlayerLink({
  href,
  back,
  ...rest
}: Omit<ComponentProps<typeof Link>, "href"> & {
  href: string;
  back?: boolean;
}) {
  const nav = useContext(Navigation);
  return (
    <Link
      {...rest}
      href={back && nav ? nav.origin : href}
      prefetch={false}
      onClick={(event) => {
        if (
          !nav ||
          event.button ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        event.preventDefault();
        if (back) history.back();
        else nav.open(href, event.currentTarget);
      }}
    />
  );
}

export function PreviewPlayerLink({
  id,
  view,
  children,
  className,
}: {
  id: string;
  view: "scenarios" | "playlists";
  children: ReactNode;
  className: string;
}) {
  const { query, progress } = useContext(PlayerFilters);
  return (
    <Link className={className} href={playerHref(id, view, query, progress)}>
      {children}
    </Link>
  );
}

export function PlaylistPlayerLink({
  id,
  children,
}: {
  id: string;
  children: ReactNode;
}) {
  const { query, progress } = useContext(PlayerFilters);
  return (
    <PlayerLink href={playerHref(id, "playlists", query, progress)}>
      {children}
    </PlayerLink>
  );
}

// Keep Library rows mounted for this history entry. Neither private results
// nor continuation cursors need to be copied to storage or browser history.
export function PlayerNavigation({
  children,
  origin,
  query,
  progress,
}: {
  children: ReactNode;
  origin: string;
  query: string;
  progress?: Progress;
}) {
  const [path, setPath] = useState<string | null>(null);
  const position = useRef<{ opener: HTMLAnchorElement; top: number } | null>(
    null,
  );
  useEffect(() => {
    function sync() {
      if (!history.state?.collectionPreview)
        setPath(
          history.state?.collectionPlayer
            ? location.pathname + location.search
            : null,
        );
    }
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  useLayoutEffect(() => {
    if (!position.current) return;
    if (!path) position.current.opener.focus({ preventScroll: true });
    window.scrollTo({
      top: path ? 0 : position.current.top,
      behavior: "instant",
    });
  }, [path]);
  function open(href: string, opener: HTMLAnchorElement) {
    if (!path) {
      position.current = { opener, top: window.scrollY };
      history.pushState({ collectionPlayer: true }, "", href);
    } else history.replaceState({ collectionPlayer: true }, "", href);
    setPath(href);
  }
  return (
    <Navigation.Provider value={{ open, origin }}>
      <div
        inert={!!path}
        aria-hidden={!!path}
        className={path ? styles.parkedRows : undefined}
      >
        <PlayerFilters.Provider value={{ query, progress }}>
          {children}
        </PlayerFilters.Provider>
      </div>
      {path && <OpenedPlayer key={path} path={path} />}
    </Navigation.Provider>
  );
}

export function PlayerUnavailable() {
  return (
    <Recovery
      title="Player unavailable"
      description="We can’t show this collection. Try searching for another player in the Library."
    >
      <PlayerLink href="/library" back className="primary-action">
        Back to Library
      </PlayerLink>
    </Recovery>
  );
}

function OpenedPlayer({ path }: { path: string }) {
  const [content, setContent] = useState<ReactNode>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let active = true;
    const url = new URL(path, location.href);
    const id = url.pathname.split("/").at(-1)!;
    if (usesSampleData()) {
      setContent(
        <SampleView
          view="player"
          id={id}
          query={url.searchParams.get("query") ?? ""}
        />,
      );
      return;
    }
    import("@/app/library/player-action")
      .then(({ loadPlayerCollection }) =>
        loadPlayerCollection(id, Object.fromEntries(url.searchParams)),
      )
      .then((result) => {
        if (active) setContent(result);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [path, attempt]);
  useLayoutEffect(() => {
    root.current?.querySelector("h1")?.focus({ preventScroll: true });
  }, [content, failed]);
  return (
    <div ref={root}>
      {failed ? (
        <Recovery
          failed
          title="The player collection couldn’t load."
          description="Check your connection and try again."
        >
          <button
            className="primary-action"
            onClick={() => {
              setFailed(false);
              setAttempt(attempt + 1);
            }}
          >
            Retry
          </button>
          <PlayerLink href="/library" back className="secondary-action">
            Back to Library
          </PlayerLink>
        </Recovery>
      ) : content === null ? (
        <PlayerUnavailable />
      ) : (
        (content ?? (
          <main className={`product ${styles.library}`}>
            <header className={styles.player}>
              <PlayerLink href="/library" back>
                Back to Library
              </PlayerLink>
              <CollectionLoading
                label="Loading player…"
                kind={path.includes("view=playlists") ? "playlist" : "scenario"}
              />
            </header>
          </main>
        ))
      )}
    </div>
  );
}
