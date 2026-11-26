import { lazy, Suspense, useState, type SyntheticEvent } from "react";
import { useLocation, useNavigate } from "react-router";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import RouteLink from "./RouteLink";
import { LibraryItemMenu } from "./LibraryItemMenu";
import { Heart, ListMusic, RotateCcw, Upload } from "./icons";
import { flowPath, playlistPath } from "../navigation/playlistPaths.ts";
import type { PlaylistStatus } from "../utils/playlistStats.ts";
import { applyCustomOrder } from "../utils/playlistOrder.ts";
import { playlistOrderQueryOptions } from "../utils/playlistOrderQuery.ts";
import { usersClient } from "../utils/api/clients/users.ts";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { useTrackSaveActions } from "../hooks/useTrackSaveActions.ts";
import { useActivePlaylistDrag, type PlaylistDrag } from "../utils/playlistDrag.ts";
import {
  canAddTracksToPlaylist,
  normalizePlaylistTrackEntry,
  reserveUniquePlaylistName,
} from "../utils/staticPlaylists.ts";
import { staticPlaylistsClient } from "../utils/api/clients/staticPlaylists.ts";
import { getApiErrorMessage } from "../utils/api/errors.ts";
import { queryKeys } from "../queryClient.ts";
import type { SidebarPlaylistEntry } from "./SidebarSortablePlaylists.tsx";

const SidebarSortablePlaylists = lazy(() => import("./SidebarSortablePlaylists"));
// The menus load on the first right-click, keeping them out of the first page load.
const SidebarStaticPlaylistMenu = lazy(() =>
  import("./SidebarPlaylistMenu.tsx").then((m) => ({ default: m.SidebarStaticPlaylistMenu })),
);
const SidebarFlowMenu = lazy(() =>
  import("./SidebarPlaylistMenu.tsx").then((m) => ({ default: m.SidebarFlowMenu })),
);

type SidebarPlaylistsProps = {
  status: PlaylistStatus | undefined;
  hasPlaylistAccess: boolean;
  iconsOnly: boolean;
  onTooltip?: (event: SyntheticEvent<HTMLElement>) => void;
};

const FAVORITES_PATH = "/library/favorites";

function usePlaylistOrder(enabled: boolean) {
  const { user } = useAuth();
  const { showError } = useToast();
  const queryClient = useQueryClient();
  const options = playlistOrderQueryOptions(user?.id);
  const { data, isLoading } = useQuery({ ...options, enabled });
  const [dropped, setDropped] = useState<string[]>();
  const { mutate } = useMutation({
    scope: { id: "playlist-order" },
    mutationFn: (ids: string[]) =>
      parseResponse(usersClient.me["playlist-order"].$put({ json: { ids } })),
    onSuccess: (saved) => queryClient.setQueryData(options.queryKey, saved),
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: options.queryKey });
      showError("Couldn't save playlist order");
    },
    onSettled: (_saved, _error, ids) =>
      setDropped((current) => (current === ids ? undefined : current)),
  });
  const saveOrder = (ids: string[]) => {
    setDropped(ids);
    mutate(ids);
  };
  return { order: dropped ?? data?.ids ?? [], isLoading, saveOrder };
}

function SidebarFavoritesRow({
  iconsOnly,
  onTooltip,
}: {
  iconsOnly: boolean;
  onTooltip?: SidebarPlaylistsProps["onTooltip"];
}) {
  const { pathname } = useLocation();
  const active = pathname === FAVORITES_PATH;
  return (
    <RouteLink
      to={FAVORITES_PATH}
      className={`sidebar-link sidebar-link--${iconsOnly ? "icons" : "full"} sidebar-playlist${active ? " is-active" : ""}`}
      aria-current={active ? "page" : undefined}
      aria-label={iconsOnly ? "Favorites" : undefined}
      onMouseEnter={onTooltip}
      onFocus={onTooltip}
    >
      <span className="sidebar-playlist__art sidebar-playlist__art--favorites" aria-hidden="true">
        <Heart fill="currentColor" />
      </span>
      {iconsOnly ? (
        <span className="sidebar-tooltip">Favorites</span>
      ) : (
        <span className="sidebar-player__copy">
          <span className="sidebar-player__title">Favorites</span>
          <span className="sidebar-player__subtitle">Library</span>
        </span>
      )}
    </RouteLink>
  );
}

async function loadDraggedTracks(drag: PlaylistDrag, showError: (message: string) => void) {
  try {
    const tracks = await drag.load();
    if (tracks.length === 0) showError(`Nothing to add from ${drag.label}`);
    return tracks;
  } catch {
    showError(`Couldn't load ${drag.label}. Nothing was added.`);
    return [];
  }
}

function useDropTracks() {
  const { showError } = useToast();
  const { onBulkAddToPlaylist } = useTrackSaveActions();
  return async (playlistId: string, drag: PlaylistDrag) => {
    if (!onBulkAddToPlaylist) return;
    const tracks = await loadDraggedTracks(drag, showError);
    if (tracks.length) await onBulkAddToPlaylist(tracks, { playlistId });
  };
}

const PLAYLIST_APPEAR_TIMEOUT_MS = 30_000;

function playlistAppears(queryClient: QueryClient, playlistId: string) {
  const present = () =>
    queryClient
      .getQueryData<PlaylistStatus>(queryKeys.playlistStatus)
      ?.staticPlaylists.some((playlist) => playlist.id === playlistId) === true;
  return new Promise<boolean>((resolve) => {
    if (present()) return resolve(true);
    const stop = (found: boolean) => {
      window.clearTimeout(timeout);
      unsubscribe();
      resolve(found);
    };
    const unsubscribe = queryClient.getQueryCache().subscribe(() => {
      if (present()) stop(true);
    });
    const timeout = window.setTimeout(() => stop(false), PLAYLIST_APPEAR_TIMEOUT_MS);
    void queryClient.invalidateQueries({ queryKey: queryKeys.playlistStatus });
  });
}

function useDropNewPlaylist(
  playlists: PlaylistStatus["staticPlaylists"],
  saveOrder: (ids: string[]) => void,
) {
  const { showSuccess, showError } = useToast();
  const queryClient = useQueryClient();
  return async (drag: PlaylistDrag, orderWithNew: (playlistId: string) => string[]) => {
    const tracks = (await loadDraggedTracks(drag, showError))
      .map(normalizePlaylistTrackEntry)
      .filter((track) => track !== null);
    if (tracks.length === 0) return;
    const name = reserveUniquePlaylistName(playlists, drag.newPlaylistName ?? drag.label);
    try {
      const { playlistId } = await parseResponse(
        staticPlaylistsClient["static-playlists"].$post({ json: { name, tracks } }),
      );
      showSuccess(`Created ${name}`);
      // The server creates the playlist in its queue, and the saved order keeps
      // only playlists that exist, so the order waits until the new one shows up.
      if (playlistId && (await playlistAppears(queryClient, playlistId))) {
        saveOrder(orderWithNew(playlistId));
      }
    } catch (error) {
      showError(getApiErrorMessage(error, "Couldn't create the playlist. Nothing was added."));
    }
  };
}

function SidebarPlaylists({
  status,
  hasPlaylistAccess,
  iconsOnly,
  onTooltip,
}: SidebarPlaylistsProps) {
  const { order, isLoading, saveOrder } = usePlaylistOrder(hasPlaylistAccess);
  const navigate = useNavigate();
  const { user } = useAuth();
  const dragActive = useActivePlaylistDrag();
  const [menu, setMenu] = useState<{ id: string; at: { x: number; y: number } } | null>(null);
  const dropTracks = useDropTracks();
  const dropNewPlaylist = useDropNewPlaylist(status?.staticPlaylists ?? [], saveOrder);
  const entries: SidebarPlaylistEntry[] =
    hasPlaylistAccess && status && !isLoading
      ? applyCustomOrder(
          [
            ...status.staticPlaylists.map((playlist) => ({
              id: playlist.id,
              name: playlist.name,
              kind: "Playlist",
              path: playlistPath(playlist.id),
              droppable: canAddTracksToPlaylist(playlist, user?.id),
              playlist,
            })),
            ...status.flows.map((flow) => ({
              id: flow.id,
              name: flow.name,
              kind: "Flow",
              path: flowPath(flow.id),
              droppable: false,
              flow,
            })),
          ],
          order,
        )
      : [];
  const menuEntry = menu ? entries.find((entry) => entry.id === menu.id) : undefined;

  return (
    <nav className="sidebar-playlists" aria-label="Your playlists">
      {iconsOnly || !hasPlaylistAccess ? null : (
        <div className="sidebar-playlists__head-row" data-library-menu-target>
          <RouteLink to="/library/playlists" className="sidebar-playlists__head">
            Playlists
          </RouteLink>
          <LibraryItemMenu
            label="Playlists"
            triggerLabel="Playlist options"
            triggerClassName="native-library-item-menu__trigger sidebar-playlists__menu"
            items={[
              {
                id: "new",
                label: "New playlist",
                icon: ListMusic,
                onSelect: () => navigate("/library/playlists", { state: { openCreate: true } }),
              },
              {
                id: "import",
                label: "Import playlist",
                icon: Upload,
                onSelect: () => navigate("/library/playlists", { state: { openImport: true } }),
              },
              ...(order.length > 0
                ? [
                    {
                      id: "reset",
                      label: "Reset order",
                      icon: RotateCcw,
                      onSelect: () => saveOrder([]),
                    },
                  ]
                : []),
            ]}
          />
        </div>
      )}
      <div className="sidebar-playlists__list">
        <SidebarFavoritesRow iconsOnly={iconsOnly} onTooltip={onTooltip} />
        {entries.length > 0 ? (
          <Suspense fallback={null}>
            <SidebarSortablePlaylists
              entries={entries}
              iconsOnly={iconsOnly}
              onTooltip={onTooltip}
              onReorder={saveOrder}
              dragActive={dragActive}
              onOpenMenu={(menuEntry, at) => setMenu({ id: menuEntry.id, at })}
              onDropTracks={(playlistId, drag) => void dropTracks(playlistId, drag)}
              onDropNewPlaylist={(index, where, drag) =>
                void dropNewPlaylist(drag, (playlistId) => {
                  const ids = entries.map(({ id }) => id);
                  ids.splice(where === "before" ? index : index + 1, 0, playlistId);
                  return ids;
                })
              }
            />
          </Suspense>
        ) : null}
      </div>
      <Suspense fallback={null}>
        {menuEntry?.playlist && menu ? (
          <SidebarStaticPlaylistMenu key={menu.id} playlist={menuEntry.playlist} at={menu.at} />
        ) : menuEntry?.flow && menu ? (
          <SidebarFlowMenu key={menu.id} flow={menuEntry.flow} at={menu.at} />
        ) : null}
      </Suspense>
    </nav>
  );
}

export default SidebarPlaylists;
