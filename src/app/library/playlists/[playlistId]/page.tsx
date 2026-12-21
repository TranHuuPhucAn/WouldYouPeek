import { loadPlaylistPreview } from "../../preview-action";
import LibraryPlaylistsPage from "../page";
import { getPublishedPlaylist } from "@/server/playlists/service";
import {
  getPublicPageMetadata,
  getUnavailableMetadata,
} from "@/server/metadata";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ playlistId: string }>;
}) {
  const { playlistId } = await params;
  try {
    const playlist = await getPublishedPlaylist(playlistId);
    return getPublicPageMetadata({
      title: playlist.title,
      description: playlist.description,
      path: `/library/playlists/${playlist.id}`,
    });
  } catch {
    return getUnavailableMetadata("Playlist unavailable");
  }
}
export default async function LibraryPlaylistPage({
  params,
}: {
  params: Promise<{ playlistId: string }>;
}) {
  const { playlistId } = await params;
  const [library, preview] = await Promise.all([
    LibraryPlaylistsPage({ searchParams: Promise.resolve({}) }),
    loadPlaylistPreview(playlistId),
  ]);
  return (
    <>
      {library}
      {preview}
    </>
  );
}
