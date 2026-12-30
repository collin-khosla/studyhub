import { describe, expect, it } from 'vitest';
import { addMonths, diffDays, isoWeek, parseTime, startOfWeek } from '../dates';
import type { Item, Recurrence } from '../types';
import { build } from './records';
import { describeRepeat, occurrencesOf } from './recurrence';

const rep = (r: Partial<Recurrence>): Recurrence => ({ freq: 'weekly', interval: 1, weekdays: [], until: null, ...r });
const item = (p: Partial<Item>) => build('items', { title: 'x', ...p });
const dates = (i: Item, from: string, to: string) => occurrencesOf(i, from, to).map((o) => o.date);

describe('occurrencesOf', () => {
  it('returns a multi-day item whenever it touches the range', () => {
    const i = item({ start: '2026-12-28', end: '2027-01-02' });
    expect(occurrencesOf(i, '2027-01-01', '2027-01-31')).toHaveLength(1);
    expect(occurrencesOf(i, '2027-01-03', '2027-01-31')).toHaveLength(0);
  });
  it('repeats weekly on chosen weekdays, never before the first date', () => {
    const i = item({ end: '2026-12-30', repeat: rep({ weekdays: [1, 3] }) });
    expect(dates(i, '2026-12-27', '2027-01-07')).toEqual(['2026-12-30', '2027-01-04', '2027-01-06']);
  });
  it('honours intervals, end dates and skipped dates', () => {
    const i = item({ end: '2026-12-01', repeat: rep({ interval: 2, until: '2027-01-12' }), skips: ['2026-12-29'] });
    expect(dates(i, '2026-12-01', '2027-03-01')).toEqual(['2026-12-01', '2026-12-15', '2027-01-12']);
  });
  it('clamps monthly repeats to short months without drifting', () => {
    const i = item({ end: '2027-01-31', repeat: rep({ freq: 'monthly' }) });
    expect(dates(i, '2027-01-01', '2027-04-30')).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
  });
  it('gives the same answer however far ahead it is asked', () => {
    for (const freq of ['daily', 'weekly', 'monthly', 'yearly'] as const) {
      const i = item({ end: '2024-02-29', repeat: rep({ freq, interval: 3 }) });
      const all = dates(i, '2024-01-01', '2034-12-31');
      expect(dates(i, '2030-03-01', '2032-06-30')).toEqual(all.filter((d) => d >= '2030-03-01' && d <= '2032-06-30'));
    }
  });
  it('keeps multi-day repeats that begin before the range', () => {
    const i = item({ start: '2026-12-25', end: '2026-12-28', repeat: rep({}) });
    expect(dates(i, '2027-01-04', '2027-01-05')).toEqual(['2027-01-01']);
  });
  it('describes rules in plain words', () => {
    expect(describeRepeat(rep({ weekdays: [1, 2, 3, 4, 5] }))).toBe('Every weekday');
    expect(describeRepeat(rep({ interval: 2, weekdays: [3, 1] }))).toBe('Every 2 weeks on Mon, Wed');
  });
});

describe('dates', () => {
  it('counts days correctly across daylight-saving changes and years', () => {
    expect(diffDays('2027-03-13', '2027-03-15')).toBe(2);
    expect(diffDays('2026-12-31', '2027-01-01')).toBe(1);
    expect(addMonths('2026-12-31', 2)).toBe('2027-02-28');
    expect(startOfWeek('2026-12-29', 1)).toBe('2026-12-28');
    expect(isoWeek('2026-12-29')).toBe(53);
    expect(isoWeek('2027-01-04')).toBe(1);
  });
  it('reads times the way people type them', () => {
    expect(['5', '5pm', '5:30 pm', '17:30', '0930', '12am', '9'].map(parseTime)).toEqual(['17:00', '17:00', '17:30', '17:30', '09:30', '00:00', '09:00']);
    expect(['', '25', '13pm', '5:75', 'noon'].map(parseTime)).toEqual([null, null, null, null, null]);
  });
});
