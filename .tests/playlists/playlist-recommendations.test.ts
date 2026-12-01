import assert from "node:assert/strict";
import { afterAll, afterEach, test, vi } from "vite-plus/test";
import { cleanupIsolatedState, setupIsolatedBackend } from "../helpers/backendTestHarness.ts";

const [state, { flowTrackSource }, { pickSeedArtists, recommendPlaylistTracks }] =
  await setupIsolatedBackend(
    "playlist-recommendations",
    () => import("../../backend/services/flows/flowTrackSource.ts"),
    () => import("../../backend/services/playlists/playlistRecommendations.ts"),
  );

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupIsolatedState(state);
});

const ARTIST_MBID = "1f9df192-a621-4f54-8850-2c5373b7eac9";

const track = (artistName: string, trackName: string, artistMbid: string | null = null) => ({
  artistName,
  trackName,
  artistMbid,
});

const pick = (artistName: string, trackName: string, albumMbid: string | null = null) => {
  const entry = flowTrackSource._buildTrackEntry({
    artistName,
    trackName,
    albumName: albumMbid ? `${trackName} Album` : null,
    albumMbid,
    reason: "Similar to Seed",
  });
  assert.ok(entry);
  return entry;
};

test("seeds favor the artists a playlist holds most and keep a known MBID", () => {
  const tracks = [
    track("Once", "A"),
    track("Often", "B"),
    track("Often", "C", ARTIST_MBID),
    track("Often", "D"),
  ];
  const seeds = pickSeedArtists(tracks, () => 0.5, 1);
  assert.deepEqual(seeds, [{ name: "Often", mbid: ARTIST_MBID, count: 3 }]);
  assert.equal(pickSeedArtists(tracks, () => 0.5).length, 2);
  assert.deepEqual(
    pickSeedArtists([], () => 0.5),
    [],
  );
});

test("suggestions leave out tracks already in the playlist and artists already shown", async () => {
  const focus = vi
    .spyOn(flowTrackSource, "getFocusTracks")
    .mockResolvedValue([
      pick("Kept", "Already Here"),
      pick("Fresh", "New Song", "6c2b8a4e-3a4f-4c7f-9a59-111111111111"),
    ]);

  const suggestions = await recommendPlaylistTracks({
    tracks: [
      track("Kept", "Already Here"),
      track("Seed", "Song", ARTIST_MBID),
      track("Seed", "Other Song"),
    ],
    userId: 1,
    skipArtists: ["Shown Before"],
    random: () => 0.5,
  });

  const [, flow, context] = focus.mock.calls[0] ?? [];
  assert.deepEqual(flow?.relatedArtists, [ARTIST_MBID, "Kept"]);
  assert.ok(context?.excludeArtistKeys?.has("name:shown before"));
  assert.deepEqual(
    suggestions.map(({ title, artistName, albumMbid }) => ({ title, artistName, albumMbid })),
    [{ title: "New Song", artistName: "Fresh", albumMbid: "6c2b8a4e-3a4f-4c7f-9a59-111111111111" }],
  );
  assert.match(suggestions[0]?.coverUrl ?? "", /release-group\/6c2b8a4e-.*\/cover\/image/);
});
