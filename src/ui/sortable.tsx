import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react';
import type { ReactNode } from 'react';
import { cx, IconButton } from './controls';

export const useSortSensors = () =>
  useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

function Row<T>({ id, item, name, index, count, move, children }: { id: string; item: T; name: string; index: number; count: number; move: (from: number, to: number) => void; children: (item: T) => ReactNode }) {
  const s = useSortable({ id });
  return (
    <li ref={s.setNodeRef} className={cx('sort-row', s.isDragging && 'dragging')} style={{ transform: CSS.Translate.toString(s.transform), transition: s.transition }}>
      <button type="button" className="icon-btn sm grip" {...s.attributes} {...s.listeners} aria-label={`Drag ${name}`}><GripVertical size={16} aria-hidden /></button>
      <div className="main">{children(item)}</div>
      <IconButton small icon={ArrowUp} label={`Move ${name} up`} disabled={index === 0} onClick={() => move(index, index - 1)} />
      <IconButton small icon={ArrowDown} label={`Move ${name} down`} disabled={index === count - 1} onClick={() => move(index, index + 1)} />
    </li>
  );
}

/** Reorder by drag, by keyboard, or with the arrow buttons. */
export function SortableList<T>({ items, idOf, nameOf, onReorder, children }: { items: T[]; idOf: (t: T) => string; nameOf: (t: T) => string; onReorder: (next: T[]) => void; children: (item: T) => ReactNode }) {
  const sensors = useSortSensors();
  const ids = items.map(idOf);
  const move = (from: number, to: number) => onReorder(arrayMove(items, from, to));
  const onDragEnd = ({ active, over }: DragEndEvent) => { if (over && active.id !== over.id) move(ids.indexOf(String(active.id)), ids.indexOf(String(over.id))); };
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ul>{items.map((it, i) => <Row key={ids[i]} id={ids[i]} item={it} name={nameOf(it)} index={i} count={items.length} move={move}>{children}</Row>)}</ul>
      </SortableContext>
    </DndContext>
  );
}
