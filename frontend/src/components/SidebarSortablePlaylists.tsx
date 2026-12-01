import { useState, type DragEvent, type SyntheticEvent } from "react";
import { useLocation } from "react-router";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import RouteLink from "./RouteLink";
import { SortableList } from "./SortableList";
import { usePlaylistArtwork } from "../hooks/usePlaylistArtwork.ts";
import { PlaylistArtworkThumb } from "./PlaylistArtworkThumb.tsx";
import { activePlaylistDrag, type PlaylistDrag } from "../utils/playlistDrag.ts";
import type { Flow, StaticPlaylist } from "../utils/playlistStats.ts";

export type SidebarPlaylistEntry = {
  id: string;
  name: string;
  kind: string;
  path: string;
  droppable: boolean;
  playlist?: StaticPlaylist;
  flow?: Flow;
};

export type DropZone = "into" | "before" | "after";

const dropZoneClass: Record<DropZone, string> = {
  into: " is-drop-target",
  before: " is-drop-before",
  after: " is-drop-after",
};

function SidebarPlaylistRow({
  entry,
  iconsOnly,
  onTooltip,
  dragActive,
  onDropTracks,
  onDropNewPlaylist,
  onOpenMenu,
}: {
  entry: SidebarPlaylistEntry;
  iconsOnly: boolean;
  onTooltip?: (event: SyntheticEvent<HTMLElement>) => void;
  dragActive: PlaylistDrag | null;
  onDropTracks: (playlistId: string, drag: PlaylistDrag) => void;
  onDropNewPlaylist: (where: Exclude<DropZone, "into">, drag: PlaylistDrag) => void;
  onOpenMenu: (entry: SidebarPlaylistEntry, at: { x: number; y: number }) => void;
}) {
  const { pathname } = useLocation();
  const { artworkUrlFor } = usePlaylistArtwork();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: entry.id,
  });
  const [zone, setZone] = useState<DropZone | null>(null);
  const active = pathname === entry.path;
  const acceptsTracks = (drag: PlaylistDrag) =>
    entry.droppable && !drag.excludedPlaylistIds?.includes(entry.id);
  // The edges of a row drop between playlists and make a new one; the middle
  // adds to the playlist itself when it takes tracks.
  const zoneAt = (event: DragEvent<HTMLElement>, drag: PlaylistDrag): DropZone => {
    const rect = event.currentTarget.getBoundingClientRect();
    const position = (event.clientY - rect.top) / rect.height;
    if (acceptsTracks(drag) && position >= 0.25 && position <= 0.75) return "into";
    return position < 0.5 ? "before" : "after";
  };
  const handleDragOver = (event: DragEvent<HTMLElement>) => {
    const drag = activePlaylistDrag();
    if (!drag) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setZone(zoneAt(event, drag));
  };
  const handleDragLeave = (event: DragEvent<HTMLElement>) => {
    const next = event.relatedTarget;
    if (!(next instanceof Node && event.currentTarget.contains(next))) setZone(null);
  };
  const handleDrop = (event: DragEvent<HTMLElement>) => {
    const drag = activePlaylistDrag();
    setZone(null);
    if (!drag) return;
    event.preventDefault();
    const target = zoneAt(event, drag);
    if (target === "into") onDropTracks(entry.id, drag);
    else onDropNewPlaylist(target, drag);
  };
  const muted = dragActive !== null && !acceptsTracks(dragActive);
  return (
    <RouteLink
      ref={setNodeRef}
      to={entry.path}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`sidebar-link sidebar-link--${iconsOnly ? "icons" : "full"} sidebar-playlist${active ? " is-active" : ""}${isDragging ? " is-dragging" : ""}${dragActive ? " is-drag-active" : ""}${dragActive && zone ? dropZoneClass[zone] : ""}${muted ? " is-drop-muted" : ""}`}
      aria-current={active ? "page" : undefined}
      aria-label={iconsOnly ? entry.name : undefined}
      aria-roledescription={attributes["aria-roledescription"]}
      aria-describedby={attributes["aria-describedby"]}
      draggable={false}
      onDragStart={(event) => event.preventDefault()}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onContextMenu={(event) => {
        if (!entry.playlist && !entry.flow) return;
        event.preventDefault();
        onOpenMenu(entry, { x: event.clientX, y: event.clientY });
      }}
      onMouseEnter={onTooltip}
      onFocus={onTooltip}
      {...listeners}
    >
      <PlaylistArtworkThumb
        sizes="2rem"
        artworkUrl={artworkUrlFor(entry.id)}
        name={entry.name}
        className="sidebar-playlist__art"
      />
      {iconsOnly ? (
        <span className="sidebar-tooltip">{entry.name}</span>
      ) : (
        <span className="sidebar-player__copy">
          <span className="sidebar-player__title">{entry.name}</span>
          <span className="sidebar-player__subtitle">{entry.kind}</span>
        </span>
      )}
    </RouteLink>
  );
}

export default function SidebarSortablePlaylists({
  entries,
  iconsOnly,
  onTooltip,
  onReorder,
  dragActive,
  onDropTracks,
  onDropNewPlaylist,
  onOpenMenu,
}: {
  entries: SidebarPlaylistEntry[];
  iconsOnly: boolean;
  onTooltip?: (event: SyntheticEvent<HTMLElement>) => void;
  onReorder: (ids: string[]) => void;
  dragActive: PlaylistDrag | null;
  onDropTracks: (playlistId: string, drag: PlaylistDrag) => void;
  onDropNewPlaylist: (index: number, where: Exclude<DropZone, "into">, drag: PlaylistDrag) => void;
  onOpenMenu: (entry: SidebarPlaylistEntry, at: { x: number; y: number }) => void;
}) {
  return (
    <SortableList
      ids={entries.map(({ id }) => id)}
      titleOf={(id) => entries.find((entry) => entry.id === id)?.name ?? "Playlist"}
      onReorder={onReorder}
    >
      {entries.map((entry, index) => (
        <SidebarPlaylistRow
          key={entry.id}
          entry={entry}
          iconsOnly={iconsOnly}
          onTooltip={onTooltip}
          dragActive={dragActive}
          onDropTracks={onDropTracks}
          onOpenMenu={onOpenMenu}
          onDropNewPlaylist={(where, drag) => onDropNewPlaylist(index, where, drag)}
        />
      ))}
    </SortableList>
  );
}
