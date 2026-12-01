import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { AlertCircle, Plus } from "../../components/icons";
import { DotLoader } from "../../components/DotLoader";
import { songQueueTrack } from "../../components/SearchSongList";
import { SkeletonCollectionTracks, SkeletonStatus } from "../../components/Skeletons";
import { TrackList } from "../../components/TrackList";
import TooltipButton from "../../components/TooltipButton";
import { useAudioQueue } from "../../contexts/audioQueueContext";
import { formatDuration } from "../library/libraryShared.tsx";
import { useToast } from "../../contexts/ToastContext";
import { queryClient, queryKeys } from "../../queryClient.ts";
import { staticPlaylistsClient } from "../../utils/api/clients/staticPlaylists.ts";
import { resolveAuthenticatedApiAssetUrl } from "../../utils/api/core.ts";
import { getApiErrorMessage } from "../../utils/api/errors.ts";
import type { PlaylistStatus, StaticPlaylist } from "../../utils/playlistStats.ts";
import type { SearchItem } from "../../utils/searchNavigation.ts";
import { searchTrackPayload } from "../searchPageUtils.ts";

const playlistRoute = staticPlaylistsClient["static-playlists"][":playlistId"];
const MAX_SKIPPED_ARTISTS = 100;
const TRACK_ARRIVAL_TIMEOUT_MS = 30_000;

const playlistTrackCount = (playlistId: string) =>
  queryClient
    .getQueryData<PlaylistStatus>(queryKeys.playlistStatus)
    ?.staticPlaylists.find((playlist) => playlist.id === playlistId)?.trackCount ?? 0;

// Adding a track is queued, so wait for the playlist status to count it
// before reloading the list, or the reload would miss it.
function trackArrives(playlistId: string, countBefore: number) {
  return new Promise<void>((resolve) => {
    if (playlistTrackCount(playlistId) > countBefore) return resolve();
    const stop = () => {
      window.clearTimeout(timeout);
      unsubscribe();
      resolve();
    };
    const unsubscribe = queryClient.getQueryCache().subscribe(() => {
      if (playlistTrackCount(playlistId) > countBefore) stop();
    });
    const timeout = window.setTimeout(stop, TRACK_ARRIVAL_TIMEOUT_MS);
  });
}

export function PlaylistRecommendations({
  playlist,
  refreshTracks,
}: {
  playlist: StaticPlaylist;
  refreshTracks: () => Promise<void>;
}) {
  const { showSuccess, showError } = useToast();
  const { currentTrack, isPlaying, isStarting, isLoading, playTrack, togglePlayPause } =
    useAudioQueue();
  const [round, setRound] = useState(0);
  const [skipArtists, setSkipArtists] = useState<string[]>([]);
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set());
  const [adding, setAdding] = useState<ReadonlySet<string>>(new Set());
  const suggestions = useQuery({
    queryKey: queryKeys.playlistRecommendations(playlist.id, round),
    queryFn: async ({ signal }) => {
      const { tracks } = await parseResponse(
        playlistRoute.recommendations.$post(
          { param: { playlistId: encodeURIComponent(playlist.id) }, json: { skipArtists } },
          { init: { signal } },
        ),
      );
      return {
        tracks: tracks.map((track) => ({
          ...track,
          coverUrl: resolveAuthenticatedApiAssetUrl(track.coverUrl),
        })),
      };
    },
    enabled: playlist.trackCount > 0,
    staleTime: Infinity,
  });
  const tracks: SearchItem[] = (suggestions.data?.tracks ?? []).filter(
    (track) => !added.has(track.key),
  );

  const showNext = () => {
    const shown = (suggestions.data?.tracks ?? []).map((track) => track.artistName);
    setSkipArtists(shown.length ? [...skipArtists, ...shown].slice(-MAX_SKIPPED_ARTISTS) : []);
    setAdded(new Set());
    setRound(round + 1);
  };

  const addTrack = async (track: SearchItem) => {
    const key = String(track.key);
    const payload = searchTrackPayload(track);
    if (!payload.artistName || !payload.trackName || adding.has(key)) return;
    setAdding((current) => new Set(current).add(key));
    const countBefore = playlistTrackCount(playlist.id);
    try {
      await parseResponse(
        playlistRoute.tracks.$post({
          param: { playlistId: encodeURIComponent(playlist.id) },
          json: { tracks: [payload] },
        }),
      );
      setAdded((current) => new Set(current).add(key));
      showSuccess(`Added ${payload.trackName} to ${playlist.name}`);
      await trackArrives(playlist.id, countBefore);
      await refreshTracks();
    } catch (error) {
      showError(getApiErrorMessage(error, "Couldn't add the track. Nothing was added."));
    } finally {
      setAdding((current) => {
        const next = new Set(current);
        next.delete(key);
        return next;
      });
    }
  };

  const source = { type: "recommendations", id: playlist.id, label: playlist.name };
  const previews = tracks.map(songQueueTrack);
  const queue = previews.filter((track) => track !== null);
  const rows = tracks.map((track, index) => {
    const key = String(track.key);
    const preview = previews[index];
    const current = Boolean(preview && currentTrack?.id === preview.id);
    const payload = searchTrackPayload(track);
    const busy = adding.has(key);
    const label = `Add to ${playlist.name}`;
    return {
      key,
      number: index + 1,
      title: track.title || "",
      subtitle: track.artistName,
      cover: { src: track.coverUrl, label: track.albumTitle || track.title },
      time: formatDuration(track.durationMs),
      missing: true,
      active: current,
      playing: current && (isPlaying || isStarting),
      loading: current && isLoading,
      previewOnly: Boolean(preview),
      onPlay: preview
        ? () => (current ? togglePlayPause() : playTrack(preview, { source, queue }))
        : null,
      drag: { label: payload.trackName, load: () => [payload] },
      trailing: (
        <TooltipButton
          className="native-library-track__download"
          onClick={() => void addTrack(track)}
          disabled={busy}
          label={label}
          aria-label={`${label}: ${track.title}`}
        >
          {busy ? <DotLoader size="sm" label={null} /> : <Plus aria-hidden="true" />}
        </TooltipButton>
      ),
    };
  });

  if (playlist.trackCount === 0) return null;
  if (suggestions.isSuccess && suggestions.data.tracks.length === 0 && round === 0) return null;

  return (
    <section className="playlist-recommendations" aria-labelledby="playlist-recommendations-title">
      <div className="native-library-section-heading">
        <h2 id="playlist-recommendations-title">Recommended</h2>
        {suggestions.isSuccess ? (
          <button type="button" className="section-show-all" onClick={showNext}>
            Refresh
          </button>
        ) : null}
      </div>
      {suggestions.isPending ? (
        <SkeletonStatus label="Loading recommendations">
          <SkeletonCollectionTracks count={5} toolbar={false} />
        </SkeletonStatus>
      ) : suggestions.isError ? (
        <div className="search-page__notice" role="alert">
          <AlertCircle aria-hidden="true" />
          <span>Couldn’t load recommendations.</span>
          <button
            type="button"
            className="search-page__notice-action"
            onClick={() => void suggestions.refetch()}
          >
            Try again
          </button>
        </div>
      ) : rows.length ? (
        <TrackList label="Recommended tracks" variant="compact" rows={rows} />
      ) : (
        <p className="search-page__notice">No new recommendations. Refresh to start over.</p>
      )}
    </section>
  );
}
