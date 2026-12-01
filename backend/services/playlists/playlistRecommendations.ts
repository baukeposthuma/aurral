import { UUID_REGEX } from "../../../lib/uuid.ts";
import { artistMatchKeys } from "../../../lib/artistMatch.ts";
import { getBlockedArtistKeys } from "../discovery/feedback.ts";
import { getBlockedTagKeys } from "../discovery/blockedTags.ts";
import { flowTrackSource } from "../flows/flowTrackSource.ts";
import { withCoverUrls } from "../releaseGroupCoverService.ts";
import { buildCoreTrackIdentity, type PlaylistTrackInput } from "./playlistTracks.ts";

const SEED_ARTISTS = 5;
const RECOMMENDATIONS = 10;

type SeedArtist = { name: string; mbid: string | null; count: number };

// Each refresh samples other seeds, weighted by how often an artist appears,
// so a playlist's main artists lead without crowding out the rest.
export const pickSeedArtists = (
  tracks: readonly PlaylistTrackInput[],
  random: () => number = Math.random,
  count = SEED_ARTISTS,
) => {
  const artists = new Map<string, SeedArtist>();
  for (const track of tracks) {
    const name = String(track.artistName ?? "").trim();
    if (!name) continue;
    const mbid = String(track.artistMbid ?? "").trim();
    const entry = artists.get(name.toLowerCase()) ?? { name, mbid: null, count: 0 };
    entry.count += 1;
    if (!entry.mbid && UUID_REGEX.test(mbid)) entry.mbid = mbid;
    artists.set(name.toLowerCase(), entry);
  }
  return [...artists.values()]
    .map((artist) => ({ artist, rank: random() ** (1 / artist.count) }))
    .sort((left, right) => right.rank - left.rank)
    .slice(0, count)
    .map(({ artist }) => artist);
};

export async function recommendPlaylistTracks({
  tracks,
  userId,
  skipArtists = [],
  random,
}: {
  tracks: readonly PlaylistTrackInput[];
  userId: number;
  skipArtists?: readonly string[];
  random?: () => number;
}) {
  const seeds = pickSeedArtists(tracks, random);
  if (seeds.length === 0) return [];
  const inPlaylist = new Set(tracks.map(buildCoreTrackIdentity));
  const excludeArtistKeys = new Set(getBlockedArtistKeys(String(userId)));
  for (const name of skipArtists) {
    for (const key of artistMatchKeys({ name })) excludeArtistKeys.add(key);
  }
  const picks = await flowTrackSource.getFocusTracks(
    RECOMMENDATIONS * 2,
    { relatedArtists: seeds.map((seed) => seed.mbid ?? seed.name) },
    { ownerUserId: userId, excludeArtistKeys, blockedTags: getBlockedTagKeys(userId) },
  );
  const fresh = picks
    .filter((track) => !inPlaylist.has(buildCoreTrackIdentity(track)))
    .slice(0, RECOMMENDATIONS);
  return withCoverUrls(
    fresh.map((track) => ({
      id: track.albumMbid,
      coverUrl: null,
      title: track.trackName,
      artistName: track.artistName,
      artistMbid: track.artistMbid,
      albumTitle: track.albumName,
      albumMbid: track.albumMbid,
      trackMbid: track.trackMbid,
      durationMs: track.durationMs,
      reason: track.reason,
    })),
    (track) => ({ artistName: track.artistName, albumTitle: track.albumTitle ?? "" }),
  ).map(({ id: _albumId, ...track }) => ({
    ...track,
    type: "track" as const,
    key: `${track.artistName}\u0001${track.title}`,
  }));
}
