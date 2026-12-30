import { afterAll, describe, expect, it } from 'vitest';
import { addDays, addMonths, diffDays, fmt, isoWeek, startOfWeek, toISO } from './dates';
import { build } from './services/records';
import { occurrencesOf } from './services/recurrence';

// Places that change their clocks at different times, one that has skipped a whole day, and both ends of the map.
const ZONES = ['UTC', 'America/New_York', 'America/Los_Angeles', 'Europe/London', 'Asia/Kolkata', 'Australia/Lord_Howe', 'Pacific/Apia', 'Pacific/Kiritimati', 'Pacific/Pago_Pago'];
const { env } = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process;
const home = env.TZ;
afterAll(() => { if (home) env.TZ = home; else delete env.TZ; });

describe.each(ZONES)('dates in %s', (zone) => {
  const inZone = <T>(work: () => T) => { env.TZ = zone; return work(); };
  it('steps through a year one day at a time', () => inZone(() => {
    let d = '2026-12-30';
    for (let i = 0; i < 400; i++) { const next = addDays(d, 1); expect(diffDays(d, next)).toBe(1); expect(addDays(next, -1)).toBe(d); d = next; }
    expect(d).toBe('2028-02-03');
  }));
  it('keeps weekly classes on their weekday across clock changes', () => inZone(() => {
    const i = build('items', { title: 'Class', start: '2027-01-06', end: '2027-01-06', startTime: '09:00', repeat: { freq: 'weekly', interval: 1, weekdays: [], until: null } });
    const days = occurrencesOf(i, '2027-01-01', '2027-12-31').map((o) => o.date);
    expect(days).toHaveLength(52);
    expect(new Set(days.map((d) => fmt(d, { weekday: 'long' })))).toEqual(new Set(['Wednesday']));
  }));
  it('names today by the clock on the wall', () => inZone(() => {
    expect(toISO(new Date(2027, 2, 14, 0, 5))).toBe('2027-03-14');
    expect(toISO(new Date(2027, 10, 7, 23, 55))).toBe('2027-11-07');
  }));
  it('agrees on weeks and month ends', () => inZone(() => {
    expect([startOfWeek('2027-03-14', 1), startOfWeek('2027-03-14', 0)]).toEqual(['2027-03-08', '2027-03-14']);
    expect([isoWeek('2027-01-03'), isoWeek('2027-01-04'), addMonths('2028-01-31', 1)]).toEqual([53, 1, '2028-02-29']);
  }));
});
