import { analysisCredit } from "@/lib/analysis-credit";
import Link from "next/link";
import type { PlaylistReviewPreview } from "@/contracts/playlist";
export function PlaylistItemList({
  preview: { playlist, items },
}: {
  preview: PlaylistReviewPreview;
}) {
  return (
    <ol
      className="playlist-order-list"
      id="playlist-sequence"
      tabIndex={-1}
      aria-label="Playlist order"
    >
      {items.map((item, index) => (
        <li key={item.scenarioId} className="playlist-item">
          <span className="playlist-position">
            {String(index + 1).padStart(2, "0")}
          </span>
          <div>
            <h3>{item.title}</h3>
            <p>
              {item.player.displayName} · {item.map} · {item.agent}
            </p>

            <p className="quiet-note">
              Selected version {item.scenarioVersion} ·{" "}
              <Link href={`/creator/scenarios/${item.scenarioId}`}>
                Open current scenario draft
              </Link>
            </p>
            {playlist.items[index].currentVersion &&
              playlist.items[index].currentVersion !== item.scenarioVersion && (
                <Link
                  href={`/creator/playlists/${playlist.id}#playlist-item-${index}`}
                  prefetch={false}
                >
                  Newer version {playlist.items[index].currentVersion} available
                  in the editor
                </Link>
              )}
            <p className="quiet-note">
              {item.topic} ·{" "}
              {item.sourceKind === "youtube" ? "YouTube" : "Uploaded recording"}{" "}
              ·{" "}
              {analysisCredit({
                editorialOrigin: "creator",
                provenance: item.provenance,
              })}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
