import { useState, type ReactNode } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardCode,
  KeyboardSensor,
  MouseSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type Modifiers,
  type DragStartEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { restrictToVerticalAxis } from "@dnd-kit/modifiers";

const keyboardCodes = {
  start: [KeyboardCode.Space],
  cancel: [KeyboardCode.Esc],
  end: [KeyboardCode.Space, KeyboardCode.Enter, KeyboardCode.Tab],
};

// dnd-kit stops the click that ends a pointer drag from propagating but leaves its default, so a dragged link would still navigate.
const swallowClickAfterPointerDrag = ({ activatorEvent }: DragStartEvent) => {
  if (!(activatorEvent instanceof PointerEvent)) return;
  const release = () => {
    window.removeEventListener("click", swallow, true);
    window.removeEventListener("pointerdown", release, true);
  };
  const swallow = (event: MouseEvent) => {
    event.preventDefault();
    release();
  };
  window.addEventListener("click", swallow, true);
  window.addEventListener("pointerdown", release, true);
};

export function SortableList<Id extends UniqueIdentifier>({
  ids,
  titleOf,
  onReorder,
  overlay,
  onPickUp,
  mouseOnly = false,
  collisionDetection = closestCenter,
  modifiers = [restrictToVerticalAxis],
  onDrop,
  children,
}: {
  ids: Id[];
  titleOf: (id: UniqueIdentifier) => string;
  onReorder: (ids: Id[]) => void;
  overlay?: (id: UniqueIdentifier) => ReactNode;
  onPickUp?: (id: UniqueIdentifier) => void;
  // A whole row picked up by the mouse, leaving touch free to scroll.
  mouseOnly?: boolean;
  collisionDetection?: CollisionDetection;
  modifiers?: Modifiers;
  // Returns true when it handled the drop somewhere else than the list.
  onDrop?: (event: DragEndEvent | null) => boolean | void;
  children: ReactNode;
}) {
  const [activeId, setActiveId] = useState<UniqueIdentifier | null>(null);
  const pointer = useSensor(PointerSensor, { activationConstraint: { distance: 4 } });
  const mouse = useSensor(MouseSensor, { activationConstraint: { distance: 4 } });
  const keyboard = useSensor(KeyboardSensor, {
    coordinateGetter: sortableKeyboardCoordinates,
    keyboardCodes,
  });
  const sensors = useSensors(...(mouseOnly ? [mouse] : [pointer, keyboard]));
  const indexOf = (id: UniqueIdentifier) => ids.findIndex((entry) => entry === id);
  const positionOf = (id: UniqueIdentifier) => `position ${indexOf(id) + 1} of ${ids.length}`;
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${titleOf(active.id)} at ${positionOf(active.id)}.`,
    onDragOver: ({ active, over }) =>
      over ? `${titleOf(active.id)} moved to ${positionOf(over.id)}.` : undefined,
    onDragEnd: ({ active, over }) =>
      over ? `${titleOf(active.id)} dropped at ${positionOf(over.id)}.` : undefined,
    onDragCancel: ({ active }) =>
      `Reordering cancelled. ${titleOf(active.id)} stays at ${positionOf(active.id)}.`,
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveId(null);
    if (onDrop?.(event) === true) return;
    if (!over || active.id === over.id) return;
    const from = indexOf(active.id);
    const to = indexOf(over.id);
    if (from < 0 || to < 0) return;
    onReorder(arrayMove(ids, from, to));
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisionDetection}
      modifiers={modifiers}
      accessibility={{ announcements }}
      onDragStart={(event) => {
        swallowClickAfterPointerDrag(event);
        setActiveId(event.active.id);
        onPickUp?.(event.active.id);
      }}
      onDragEnd={handleDragEnd}
      onDragCancel={() => {
        setActiveId(null);
        onDrop?.(null);
      }}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        {children}
      </SortableContext>
      {overlay ? (
        <DragOverlay className="sortable-drag-overlay">
          {activeId === null ? null : overlay(activeId)}
        </DragOverlay>
      ) : null}
    </DndContext>
  );
}
