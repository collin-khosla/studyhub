import { diffDays, toMinutes } from '@/core/dates';
import type { Occurrence } from '@/core/services/recurrence';
import type { ISODate } from '@/core/types';

export interface Segment { occ: Occurrence; col: number; span: number; lane: number; startsHere: boolean; endsHere: boolean }

/** Packs items into horizontal lanes for a row of `days` days. Longer items sit on top so ranges stay readable. */
export function layoutRow(occs: Occurrence[], first: ISODate, days: number): Segment[] {
  const segs = occs.flatMap((occ) => {
    const from = diffDays(first, occ.start);
    const to = diffDays(first, occ.end);
    if (to < 0 || from >= days) return [];
    const col = Math.max(0, from);
    return [{ occ, col, span: Math.min(days - 1, to) - col + 1, lane: 0, startsHere: from >= 0, endsHere: to < days }];
  });
  segs.sort((a, b) => a.col - b.col || b.span - a.span || (a.occ.item.startTime ?? '').localeCompare(b.occ.item.startTime ?? '') || a.occ.item.createdAt - b.occ.item.createdAt);
  const ends: number[] = [];
  for (const s of segs) {
    let lane = ends.findIndex((e) => e <= s.col);
    if (lane < 0) lane = ends.length;
    ends[lane] = s.col + s.span;
    s.lane = lane;
  }
  return segs;
}

/** How many lanes each column has in total, for "+3 more". */
export const hiddenPerDay = (segs: Segment[], days: number, visible: number) =>
  Array.from({ length: days }, (_, d) => segs.filter((s) => s.lane >= visible && s.col <= d && d < s.col + s.span).length);

export interface TimedBlock { occ: Occurrence; top: number; height: number; left: number; width: number }
export const isTimed = (o: Occurrence) => !!o.item.startTime && o.start === o.end;
export const minutesOf = (o: Occurrence): [number, number] => {
  const from = toMinutes(o.item.startTime!);
  const to = o.item.endTime ? toMinutes(o.item.endTime) : from + 60;
  return [from, Math.min(1440, Math.max(to, from + 20))];
};

/** Places timed items in one day column. Overlapping items share the width evenly. */
export function layoutDay(occs: Occurrence[]): TimedBlock[] {
  const rows = occs.map((occ) => { const [from, to] = minutesOf(occ); return { occ, from, to, col: 0 }; }).sort((a, b) => a.from - b.from || b.to - a.to);
  const out: TimedBlock[] = [];
  let group: typeof rows = [];
  let groupEnd = -1;
  const flush = () => {
    const cols = Math.max(0, ...group.map((g) => g.col)) + 1;
    for (const g of group) out.push({ occ: g.occ, top: g.from / 1440, height: (g.to - g.from) / 1440, left: g.col / cols, width: 1 / cols });
    group = [];
  };
  for (const r of rows) {
    if (r.from >= groupEnd) { flush(); groupEnd = -1; }
    const used = new Set(group.filter((g) => g.to > r.from).map((g) => g.col));
    while (used.has(r.col)) r.col++;
    group.push(r);
    groupEnd = Math.max(groupEnd, r.to);
  }
  flush();
  return out;
}
