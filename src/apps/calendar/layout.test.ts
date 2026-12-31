import { describe, expect, it } from 'vitest';
import { build } from '@/core/services/records';
import type { Occurrence } from '@/core/services/recurrence';
import { hiddenPerDay, inColumn, isTimed, layoutDay, layoutRow } from './layout';

const occ = (title: string, start: string, end = start, startTime: string | null = null, endTime: string | null = null): Occurrence =>
  ({ key: title, item: build('items', { title, start, end, startTime, endTime }), date: start, start, end, done: false });

describe('layoutRow', () => {
  const week = '2026-12-28';
  it('clips ranges to the week and knows where the deadline really is', () => {
    const [a] = layoutRow([occ('a', '2026-12-25', '2027-01-08')], week, 7);
    expect(a).toMatchObject({ col: 0, span: 7, startsHere: false, endsHere: false });
    const [b] = layoutRow([occ('b', '2026-12-30', '2027-01-01')], week, 7);
    expect(b).toMatchObject({ col: 2, span: 3, startsHere: true, endsHere: true });
  });
  it('never overlaps two items in a lane, and reuses free lanes', () => {
    const segs = layoutRow([occ('long', '2026-12-28', '2026-12-30'), occ('mid', '2026-12-29', '2026-12-31'), occ('late', '2026-12-31'), occ('one', '2026-12-28')], week, 7);
    for (const a of segs) for (const b of segs) if (a !== b && a.lane === b.lane) expect(a.col + a.span <= b.col || b.col + b.span <= a.col).toBe(true);
    expect(segs.find((s) => s.occ.key === 'late')!.lane).toBe(0);
  });
  it('counts what does not fit', () => {
    const segs = layoutRow(['a', 'b', 'c', 'd'].map((t) => occ(t, '2026-12-28')), week, 7);
    expect(hiddenPerDay(segs, 7, 2)).toEqual([2, 0, 0, 0, 0, 0, 0]);
  });
});

describe('layoutDay', () => {
  it('splits width only between items that overlap', () => {
    const b = layoutDay([occ('a', 'x', 'x', '09:00', '10:00'), occ('b', 'x', 'x', '09:30', '11:00'), occ('c', 'x', 'x', '13:00', '14:00')]);
    expect(b.map((x) => x.width)).toEqual([0.5, 0.5, 1]);
    expect(b.map((x) => x.left)).toEqual([0, 0.5, 0]);
  });
  it('gives items without an end time an hour', () => expect(layoutDay([occ('a', 'x', 'x', '12:00')])[0].height).toBeCloseTo(1 / 24));
  it('lets an item use the room beside it when nothing else is there', () => {
    const b = layoutDay([occ('a', 'x', 'x', '09:00', '12:00'), occ('b', 'x', 'x', '09:00', '10:00'), occ('c', 'x', 'x', '09:30', '10:00'), occ('d', 'x', 'x', '11:00', '12:00')]);
    const at = Object.fromEntries(b.map((x) => [x.occ.key, x]));
    expect(at.a.width).toBeCloseTo(1 / 3);
    expect([at.d.left, at.d.width].map((n) => Number(n.toFixed(3)))).toEqual([0.333, 0.667]);
  });
  it('splits something that runs past midnight between its two days', () => {
    const late = occ('late', '2026-12-28', '2026-12-29', '23:00', '01:00');
    expect(isTimed(late)).toBe(true);
    expect(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30'].map((d) => inColumn(late, d))).toEqual([false, true, true, false]);
    expect(layoutDay([late], '2026-12-28')[0]).toMatchObject({ top: 23 / 24, height: 1 / 24 });
    expect(layoutDay([late], '2026-12-29')[0]).toMatchObject({ top: 0, height: 1 / 24 });
    expect(inColumn(occ('until midnight', '2026-12-28', '2026-12-29', '23:00', '00:00'), '2026-12-29')).toBe(false);
  });
});
