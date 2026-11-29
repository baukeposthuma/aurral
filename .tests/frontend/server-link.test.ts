import { test } from "vite-plus/test";
import assert from "node:assert/strict";

import { parseShareManifest } from "../../lib/shareManifest.ts";
import { serverItemPath, serverLink } from "../../frontend/src/utils/serverLink.ts";
import type { ShareItem } from "../../frontend/src/utils/shareLink.ts";

const ARTIST = "11111111-1111-4111-8111-111111111111";
const ALBUM = "22222222-2222-4222-8222-222222222222";
const TRACK = "33333333-3333-4333-8333-333333333333";

test("a server link opens what was shared on this Aurral", () => {
  const cases: [string, ShareItem, string | null][] = [
    [
      "artist by MBID",
      { kind: "artist", artistMbid: ARTIST, artistName: "A" },
      `/artist/${ARTIST}`,
    ],
    ["artist by name", { kind: "artist", artistName: "Röyksopp" }, "/go/artist?name=R%C3%B6yksopp"],
    [
      "album by MBID",
      { kind: "album", albumMbid: ALBUM, title: "B", artistName: "A" },
      `/album/${ALBUM}`,
    ],
    [
      "Library album",
      { kind: "album", libraryAlbumId: 42, title: "B", artistName: "A" },
      "/album/42",
    ],
    [
      "track on its album",
      { kind: "track", albumMbid: ALBUM, trackMbid: TRACK, title: "C", artistName: "A" },
      `/album/${ALBUM}?track=${TRACK}`,
    ],
    [
      "track by names",
      { kind: "track", title: "C", artistName: "A", albumTitle: "B" },
      "/go/album?artist=A&name=B&track=C",
    ],
    [
      "track without an album",
      { kind: "track", title: "C", artistName: "A", artistMbid: ARTIST },
      `/artist/${ARTIST}`,
    ],
    ["playlist", { kind: "playlist", playlistId: "abc", title: "P" }, "/library/playlists/abc"],
  ];
  for (const [name, item, expected] of cases) {
    assert.equal(serverItemPath(item, parseShareManifest(item)), expected, name);
  }
  assert.equal(
    serverLink("https://music.example.com/", "/album/42"),
    "https://music.example.com/album/42",
  );
  assert.equal(serverLink(null, "/album/42"), null, "no server address");
});
