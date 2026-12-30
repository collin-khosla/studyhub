import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPE, type RefObject } from 'react';
import { addDays, diffDays, fromMinutes } from '@/core/dates';
import { usePrefs } from '@/core/preferences';
import { expand, type Occurrence } from '@/core/services/recurrence';
import { useSession } from '@/core/state/session';
import { useData, useItems } from '@/core/store';
import type { ISODate, Item } from '@/core/types';
import { moveItem } from '@/features/itemActions';
import { minutesOf } from './layout';

export type Slot = { start: ISODate; end: ISODate; startTime?: string; endTime?: string };
export interface CalendarActions {
  open: (o: Occurrence, el: HTMLElement) => void;
  create: (slot: Slot, el: HTMLElement | DOMRect) => void;
  goDay: (d: ISODate) => void;
}

export const useColor = () => {
  const by = usePrefs((p) => p.calendar.colorBy);
  const subjects = useData((s) => s.subjects), types = useData((s) => s.itemTypes);
  return useCallback((i: Item) => {
    const s = i.subjectId ? subjects[i.subjectId] : undefined;
    return (by === 'subject' && s?.deletedAt === null ? s.color : undefined) ?? types[i.typeId]?.color ?? '#56645F';
  }, [by, subjects, types]);
};

export function useVisibleItems(): Item[] {
  const items = useItems();
  const hidden = useSession((s) => s.calendar.hidden);
  const subjects = useData((s) => s.subjects);
  return useMemo(() => (hidden.length ? items.filter((i) => {
    const sub = i.subjectId && subjects[i.subjectId]?.deletedAt === null ? i.subjectId : 'none';
    return !hidden.includes(sub) && !hidden.includes(i.typeId);
  }) : items), [items, hidden, subjects]);
}
export function useOccurrences(from: ISODate, to: ISODate): Occurrence[] {
  const items = useVisibleItems();
  const showDone = usePrefs((p) => p.calendar.showDone);
  return useMemo(() => expand(items, from, to).filter((o) => showDone || !o.done), [items, from, to, showDone]);
}

export function useSize<T extends HTMLElement>(): [RefObject<T | null>, { width: number; height: number }] {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ width: Math.round(e.contentRect.width), height: Math.round(e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

const dayAt = (x: number, y: number): ISODate | null =>
  (document.elementsFromPoint(x, y).find((e) => (e as HTMLElement).dataset?.day) as HTMLElement | undefined)?.dataset.day ?? null;
const gridAt = (x: number, y: number) =>
  document.elementsFromPoint(x, y).find((e) => (e as HTMLElement).dataset?.timed) as HTMLElement | undefined;
const minuteAt = (el: HTMLElement, y: number) => { const r = el.getBoundingClientRect(); return ((y - r.top) / r.height) * 1440; };
const snap = (m: number) => Math.round(m / 15) * 15;

export type DragMode = 'move' | 'start' | 'end' | 'time-move' | 'time-end';
type Preview = { key: string } & Pick<Occurrence, 'start' | 'end'> & { startTime: string | null; endTime: string | null };

/**
 * One drag implementation for every view: move an item, stretch either end, or
 * sweep across empty space to create. Mouse and pen only, so touch keeps scrolling.
 * The same changes are available without dragging through the edit dialog.
 */
export function useCalendarDrag(actions: CalendarActions) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [sweep, setSweep] = useState<Slot | null>(null);
  const dragged = useRef(false);

  const track = (e: RPE, onMove: (ev: PointerEvent) => void, onEnd: (moved: boolean) => void) => {
    const { clientX: x0, clientY: y0 } = e;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
      moved = true;
      document.body.classList.add('dragging-item');
      onMove(ev);
    };
    const stop = (ok: boolean) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key, true);
      document.body.classList.remove('dragging-item');
      if (moved) { dragged.current = true; setTimeout(() => { dragged.current = false; }, 0); }
      onEnd(ok && moved);
      setPreview(null);
      setSweep(null);
    };
    const up = () => stop(true);
    const cancel = () => stop(false);
    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.stopPropagation(); cancel(); } };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key, true);
  };

  const grab = (e: RPE, occ: Occurrence, mode: DragMode) => {
    if (e.button !== 0 || e.pointerType === 'touch') return;
    e.stopPropagation();
    const origin = dayAt(e.clientX, e.clientY);
    const grid = gridAt(e.clientX, e.clientY);
    const m0 = grid ? minuteAt(grid, e.clientY) : 0;
    let next: Preview | null = null;
    track(e, (ev) => {
      const day = dayAt(ev.clientX, ev.clientY);
      if (!day || !origin) return;
      const delta = diffDays(origin, day);
      const { startTime, endTime } = occ.item;
      const p: Preview = { key: occ.key, start: occ.start, end: occ.end, startTime, endTime };
      if (mode === 'move' || mode === 'time-move') { p.start = addDays(occ.start, delta); p.end = addDays(occ.end, delta); }
      else if (mode === 'start') p.start = addDays(occ.start, Math.min(delta, diffDays(occ.start, occ.end)));
      else if (mode === 'end') p.end = addDays(occ.end, Math.max(delta, -diffDays(occ.start, occ.end)));
      if (mode.startsWith('time') && startTime) {
        const g = gridAt(ev.clientX, ev.clientY);
        if (g) {
          const [from, to] = minutesOf(occ);
          const dm = snap(minuteAt(g, ev.clientY) - m0);
          if (mode === 'time-move') {
            const s = Math.max(0, Math.min(1439 - (to - from), from + dm));
            p.startTime = fromMinutes(s);
            p.endTime = endTime && fromMinutes(s + to - from);
          } else p.endTime = fromMinutes(Math.max(from + 15, to + dm));
        }
      }
      next = p;
      setPreview(p);
    }, (ok) => {
      const p = next;
      if (!ok || !p || (p.start === occ.start && p.end === occ.end && p.startTime === occ.item.startTime && p.endTime === occ.item.endTime)) return;
      // A single date stays a single date unless the range itself was stretched.
      const start = occ.item.start === null && p.start === p.end ? null : p.start;
      void moveItem(occ.item, occ.date, { start, end: p.end, startTime: p.startTime, endTime: p.endTime });
    });
  };

  const sweepDays = (e: RPE, from: ISODate) => {
    if (e.button !== 0 || e.pointerType === 'touch') return;
    const cell = e.currentTarget as HTMLElement;
    let slot: Slot = { start: from, end: from };
    track(e, (ev) => {
      const d = dayAt(ev.clientX, ev.clientY);
      if (d) setSweep((slot = d < from ? { start: d, end: from } : { start: from, end: d }));
    }, (ok) => ok && actions.create(slot, cell));
  };
  const sweepTime = (e: RPE, day: ISODate) => {
    if (e.button !== 0 || e.pointerType === 'touch') return;
    const col = e.currentTarget as HTMLElement;
    const m0 = Math.floor(minuteAt(col, e.clientY) / 15) * 15;
    let slot: Slot = { start: day, end: day, startTime: fromMinutes(m0), endTime: fromMinutes(m0 + 30) };
    const rect = () => { const r = col.getBoundingClientRect(); return new DOMRect(r.left, r.top + (m0 / 1440) * r.height, r.width, 30); };
    track(e, (ev) => {
      const m = snap(minuteAt(col, ev.clientY));
      const [a, b] = m < m0 ? [Math.max(0, m), m0] : [m0, Math.max(m0 + 15, m)];
      setSweep((slot = { start: day, end: day, startTime: fromMinutes(a), endTime: fromMinutes(b) }));
    }, (ok) => ok && actions.create(slot, rect()));
  };

  /** Shows items where they would land if released now. */
  const applied = useCallback((occs: Occurrence[]) => (preview ? occs.map((o) => (o.key === preview.key ? { ...o, start: preview.start, end: preview.end, item: { ...o.item, startTime: preview.startTime, endTime: preview.endTime } } : o)) : occs), [preview]);
  const wasDrag = () => dragged.current;
  return { grab, sweepDays, sweepTime, sweep, applied, dragging: preview?.key ?? null, wasDrag };
}
export type CalendarDrag = ReturnType<typeof useCalendarDrag>;
