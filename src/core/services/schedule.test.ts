import { describe, expect, it, vi } from 'vitest';
import { defaultTypes, TYPE } from '../schema';
import type { Item } from '../types';
import { build } from './records';
import { occurrencesOf } from './recurrence';
import { daysAhead, fmtReminder, leadOf, minutesUntil, reminderDue } from './reminders';
import { clashes, endAfter, fmtLength, isOvernight, lengthOf, overlapping } from './schedule';

const types = Object.fromEntries(defaultTypes().map((t) => [t.id, t]));
const day = '2026-03-02';
const item = (title: string, startTime: string | null, endTime: string | null, more: Partial<Item> = {}) => build('items', { title, typeId: TYPE.appointment, start: day, end: day, startTime, endTime, ...more });
const at = (today: string, time: string) => ({ today, time });

describe('length', () => {
  it('sets the end, into the next day when it has to', () => {
    expect(endAfter(day, '09:15', 45)).toEqual({ end: day, endTime: '10:00' });
    expect(endAfter(day, '23:30', 90)).toEqual({ end: '2026-03-03', endTime: '01:00' });
    expect(endAfter('2026-12-31', '23:00', 60)).toEqual({ end: '2027-01-01', endTime: '00:00' });
  });
  it('is read back from the times', () => {
    const t = (start: string, end: string, startTime: string | null, endTime: string | null) => lengthOf({ start, end, startTime, endTime });
    expect(t(day, day, '09:00', '09:30')).toBe(30);
    expect(t(day, '2026-03-03', '23:00', '01:00')).toBe(120);
    expect(t(day, day, '09:00', null)).toBeNull();
    expect(t(day, day, '09:00', '08:00')).toBeNull();
  });
  it('reads naturally', () => expect([15, 60, 90, 120].map(fmtLength)).toEqual(['15 min', '1 hr', '1 hr 30 min', '2 hr']));
  it('knows overnight from several days', () => {
    const o = (end: string, endTime: string) => isOvernight({ start: day, end, item: item('x', '23:00', endTime, { end }) });
    expect([o('2026-03-03', '01:00'), o(day, '23:30'), o('2026-03-05', '01:00'), o('2026-03-03', '23:30')]).toEqual([true, false, false, false]);
  });
});

describe('clashes', () => {
  const draft = { start: day, end: day, startTime: '10:00', endTime: '11:00' };
  const names = (items: Item[], d = draft, self?: string) => clashes(items, types, d, self).map((o) => o.item.title);
  it('finds what is on at the same time, and nothing that only touches it', () => {
    expect(names([item('before', '09:00', '10:00'), item('into', '09:30', '10:15'), item('inside', '10:20', '10:30'), item('after', '11:00', '12:00')])).toEqual(['into', 'inside']);
  });
  it('leaves out itself, all-day items and deadlines, and keeps exams', () => {
    const me = item('me', '10:00', '11:00');
    expect(names([me, item('all day', null, null), item('essay', '10:30', null, { typeId: TYPE.assignment }), item('exam', '10:30', '11:30', { typeId: TYPE.exam })], draft, me.id)).toEqual(['exam']);
  });
  it('sees repeats, and the night before', () => {
    const weekly = item('weekly', '10:30', '11:00', { start: '2026-02-02', end: '2026-02-02', repeat: { freq: 'weekly', interval: 1, weekdays: [1], until: null } });
    const late = item('late', '23:00', '01:00', { start: '2026-03-01', end: day });
    expect(names([weekly])).toEqual(['weekly']);
    expect(names([late], { ...draft, startTime: '00:30', endTime: '02:00' })).toEqual(['late']);
  });
  it('marks both sides of an overlap, even past a short one in between', () => {
    const occs = [item('long', '09:00', '12:00'), item('short', '09:10', '09:20'), item('late', '11:30', '12:30'), item('free', '14:00', '15:00')].flatMap((i) => occurrencesOf(i, day, day));
    const hit = overlapping(occs, types);
    expect(occs.filter((o) => hit.has(o.key)).map((o) => o.item.title)).toEqual(['long', 'short', 'late']);
  });
});

describe('reminders', () => {
  it('falls back to the usual notice', () => expect([leadOf('default', 10), leadOf('off', 10), leadOf(0, 10), leadOf(1440, 10)]).toEqual([10, null, 0, 1440]));
  it('speaks up inside the notice and never after the start', () => {
    const due = (time: string) => reminderDue(at(day, time), day, '15:00', 30);
    expect(['14:29', '14:30', '15:00', '15:01'].map(due)).toEqual([false, true, true, false]);
  });
  it('reaches into the day before', () => {
    expect(reminderDue(at('2026-03-01', '23:45'), day, '00:15', 30)).toBe(true);
    expect(reminderDue(at('2026-03-01', '14:59'), day, '15:00', 1440)).toBe(false);
    expect(reminderDue(at('2026-03-01', '15:00'), day, '15:00', 1440)).toBe(true);
    expect([daysAhead({ reminder: 10_080 }, 10), daysAhead({ reminder: 'off' }, 10), daysAhead({ reminder: 2880 }, 10)]).toEqual([7, 1, 2]);
  });
  it('has a name for every choice', () => expect([0, 5, 60, 120, 1440, 10_080].map(fmtReminder)).toEqual(['When it starts', '5 min before', '1 hour before', '2 hours before', '1 day before', '1 week before']));
});

// The clocks go forward in New York on 8 March 2026 at 2 AM, and back on 1 November.
describe('when the clocks change', () => {
  const inNewYork = <T,>(run: () => T) => { vi.stubEnv('TZ', 'America/New_York'); try { return run(); } finally { vi.unstubAllEnvs(); } };
  it('counts the hours that really pass', () => inNewYork(() => {
    expect(minutesUntil(at('2026-03-08', '01:30'), '2026-03-08', '03:30')).toBe(60);
    expect(minutesUntil(at('2026-11-01', '00:30'), '2026-11-01', '03:30')).toBe(240);
  }));
  it('"a day before" keeps the time on the clock', () => inNewYork(() => {
    expect(reminderDue(at('2026-03-07', '14:59'), '2026-03-08', '15:00', 1440)).toBe(false);
    expect(reminderDue(at('2026-03-07', '15:00'), '2026-03-08', '15:00', 1440)).toBe(true);
    expect(reminderDue(at('2026-10-31', '15:00'), '2026-11-01', '15:00', 1440)).toBe(true);
  }));
  it('a weekly appointment stays at its time', () => inNewYork(() => {
    const weekly = item('w', '09:00', '09:30', { start: '2026-03-01', end: '2026-03-01', repeat: { freq: 'weekly', interval: 1, weekdays: [0], until: null } });
    expect(occurrencesOf(weekly, '2026-03-01', '2026-03-15').map((o) => [o.date, o.item.startTime])).toEqual([['2026-03-01', '09:00'], ['2026-03-08', '09:00'], ['2026-03-15', '09:00']]);
  }));
});
