import { initialRead } from "@/server/review-read";
import styles from "@/components/creator/studio.module.css";
import { requirePageCreator } from "@/app/protected-page";
import { listOwnedPlaylists } from "@/server/creator-playlists/service";
import { PlaylistDashboard } from "@/components/creator/PlaylistDashboard";
export default async function CreatorPlaylistsPage() {
  const viewer = await requirePageCreator("/creator/playlists");
  const initial = await initialRead("creator-playlists-initial", () =>
    listOwnedPlaylists(),
  );
  return (
    <main className={`product ${styles.studio}`}>
      <PlaylistDashboard
        key={viewer.id}
        creatorId={viewer.id}
        initial={initial}
      />
    </main>
  );
}
