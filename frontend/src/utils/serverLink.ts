import { albumPath } from "../../../lib/albumPath.ts";
import type { ShareManifest } from "../../../lib/shareManifest.ts";
import { resolveAlbumPath, resolveArtistPath } from "../navigation/resolveLinks.ts";
import type { ShareItem } from "./shareLink.ts";

const text = (value: unknown) => String(value ?? "").trim();

export function serverItemPath(item: ShareItem, manifest: ShareManifest | null) {
  const artistName = manifest?.artistName || text(item.artistName);
  const artistMbid = manifest?.artistMbid || text(item.artistMbid);
  const albumMbid = manifest?.albumMbid || text(item.albumMbid);
  const libraryAlbumId = text(item.libraryAlbumId);
  const libraryArtistId = text(item.libraryArtistId);
  const title = manifest?.title || text(item.title);
  const artistPath = () =>
    artistMbid
      ? `/artist/${encodeURIComponent(artistMbid)}`
      : libraryArtistId
        ? `/library/artist/${encodeURIComponent(libraryArtistId)}`
        : resolveArtistPath({ name: artistName });

  switch (item.kind) {
    case "playlist": {
      const playlistId = text(item.playlistId);
      return playlistId ? `/library/playlists/${encodeURIComponent(playlistId)}` : null;
    }
    case "artist":
      return artistPath();
    case "album":
      return albumMbid || libraryAlbumId
        ? albumPath(albumMbid || libraryAlbumId)
        : resolveAlbumPath({ artistName, albumName: title });
    case "track": {
      const trackMbid = manifest?.trackMbid || text(item.trackMbid);
      if (albumMbid || libraryAlbumId) {
        return albumPath(albumMbid || libraryAlbumId, { track: trackMbid });
      }
      const albumName = manifest?.albumTitle || text(item.albumTitle) || text(item.albumName);
      return resolveAlbumPath({ artistName, albumName, trackName: title }) || artistPath();
    }
    default:
      return null;
  }
}

export const serverLink = (base: string | null, path: string | null) =>
  base && path ? `${base.replace(/\/+$/, "")}${path}` : null;
