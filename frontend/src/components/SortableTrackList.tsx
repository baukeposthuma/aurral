import {
  closestCenter,
  type CollisionDetection,
  type DragEndEvent,
  type Modifier,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import { useSortable } from "@dnd-kit/sortable";
import { CSS, getEventCoordinates } from "@dnd-kit/utilities";
import type { ComponentType, CSSProperties, ReactNode } from "react";
import { GripVertical } from "./icons";
import { SortableList } from "./SortableList";

export type TrackRowDrag = {
  ref: (node: HTMLElement | null) => void;
  style: CSSProperties;
  dragging: boolean;
  handle: ReactNode;
  // Set when the whole row picks the track up instead of a grip.
  activator?: ReturnType<typeof useSortable>["listeners"];
};

export type SortableTrackRowComponent = ComponentType<{
  id: string | number;
  title: string;
  children: (drag: TrackRowDrag) => ReactNode;
}>;

/** Dragging a whole row with the mouse, which can also leave the list. */
export type TrackMouseSorting = {
  isOutside: (x: number) => boolean;
  onPickUp: (id: UniqueIdentifier) => void;
  onDrop: (event: DragEndEvent | null) => boolean;
};

function SortableTrackRow({
  id,
  title,
  wholeRow,
  children,
}: {
  id: string | number;
  title: string;
  wholeRow: boolean;
  children: (drag: TrackRowDrag) => ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });
  return children({
    ref: setNodeRef,
    style: { transform: CSS.Transform.toString(transform), transition },
    dragging: isDragging,
    activator: wholeRow ? listeners : undefined,
    handle: wholeRow ? null : (
      <button
        type="button"
        ref={setActivatorNodeRef}
        className="native-library-track__grip"
        aria-label={`Reorder ${title}`}
        {...attributes}
        {...listeners}
      >
        <GripVertical aria-hidden="true" />
      </button>
    ),
  });
}

const HandleRow: SortableTrackRowComponent = (props) => (
  <SortableTrackRow {...props} wholeRow={false} />
);
const WholeRow: SortableTrackRowComponent = (props) => <SortableTrackRow {...props} wholeRow />;

// Over its list the track moves like a sidebar playlist; past the list's edge
// it becomes a card at the pointer.
function mouseSortingProps({ isOutside, onPickUp, onDrop }: TrackMouseSorting) {
  return {
    mouseOnly: true,
    collisionDetection: ((args) =>
      args.pointerCoordinates && isOutside(args.pointerCoordinates.x)
        ? []
        : closestCenter(args)) satisfies CollisionDetection,
    modifiers: [
      ({ transform, activatorEvent, draggingNodeRect }) => {
        const start = activatorEvent ? getEventCoordinates(activatorEvent) : null;
        if (!start || !draggingNodeRect || !isOutside(start.x + transform.x)) {
          return { ...transform, x: 0 };
        }
        return {
          ...transform,
          x: start.x + transform.x - draggingNodeRect.left + 12,
          y: start.y + transform.y - draggingNodeRect.top + 12,
        };
      },
    ] satisfies Modifier[],
    onPickUp,
    onDrop,
  };
}

export default function SortableTrackList({
  ids,
  titleOf,
  onReorder,
  overlay,
  onPickUp,
  mouse,
  children,
}: {
  ids: UniqueIdentifier[];
  titleOf: (id: UniqueIdentifier) => string;
  onReorder: (keys: UniqueIdentifier[]) => void;
  overlay: (id: UniqueIdentifier) => ReactNode;
  onPickUp?: (id: UniqueIdentifier) => void;
  mouse?: TrackMouseSorting;
  children: (SortableRow: SortableTrackRowComponent) => ReactNode;
}) {
  return (
    <SortableList
      ids={ids}
      titleOf={titleOf}
      onReorder={onReorder}
      overlay={overlay}
      {...(mouse ? mouseSortingProps(mouse) : { onPickUp })}
    >
      {children(mouse ? WholeRow : HandleRow)}
    </SortableList>
  );
}
