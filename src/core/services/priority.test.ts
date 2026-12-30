import { describe, expect, it } from 'vitest';
import { addDays } from '../dates';
import { defaultTypes, TYPE } from '../schema';
import type { Item, Size } from '../types';
import { buildTasks, compareTasks, rank, type RankInput } from './priority';
import { build } from './records';

const now = { today: '2026-12-29', time: '12:00' };
const types = Object.fromEntries(defaultTypes().map((t) => [t.id, t]));
const input = (size: Size, days: number | null, extra: Partial<RankInput> = {}): RankInput => ({
  size, priority: 'auto', start: null, due: days === null ? null : addDays(now.today, days), dueTime: null, createdAt: Date.parse('2026-12-29T10:00'), ...extra,
});
const score = (size: Size, days: number | null) => rank(input(size, days), now).score;
const item = (p: Partial<Item>) => build('items', { typeId: TYPE.assignment, title: 'x', ...p });

describe('rank', () => {
  it('matches the three examples in the product brief', () => {
    expect(rank(input('L', 1), now).level).toBe('high');
    expect(score('S', 1)).toBeLessThan(score('L', 1));
    expect(rank(input('L', 21), now).level).toBe('low');
  });
  it('never drops as a deadline approaches, for any size', () => {
    for (const s of ['S', 'M', 'L'] as const) for (let d = 60; d > 0; d--) expect(score(s, d - 1)).toBeGreaterThanOrEqual(score(s, d));
  });
  it('ranks bigger work higher for the same deadline', () => {
    for (const d of [0, 1, 3, 7, 14]) {
      expect(score('L', d)).toBeGreaterThan(score('M', d));
      expect(score('M', d)).toBeGreaterThan(score('S', d));
    }
  });
  it('keeps undated tasks below anything due within a week', () => {
    expect(score('L', null)).toBeLessThan(score('S', 5));
  });
  it('lets a manual override win and says so', () => {
    const low = rank(input('L', 0, { priority: 'low' }), now);
    const high = rank(input('S', 40, { priority: 'high' }), now);
    expect([low.level, high.level]).toEqual(['low', 'high']);
    expect(high.reasons.map((r) => r.text)).toContain('Set to high');
  });
  it('explains itself with labels', () => {
    const labels = (s: Size, d: number) => rank(input(s, d), now).reasons.map((r) => r.text);
    expect(labels('L', 0)).toEqual(['Due today', 'Large workload']);
    expect(labels('S', 1)).toEqual(['Due tomorrow']);
    expect(labels('M', 3)).toEqual(['Approaching deadline']);
    expect(labels('S', -2)).toEqual(['Overdue by 2 days']);
    expect(rank(input('S', 0, { dueTime: '09:00' }), now).reasons[0].text).toBe('Overdue');
  });
  it('responds to the weighting preference', () => {
    const gap = (w: 'deadline' | 'workload') => rank(input('L', 5), now, w).score - rank(input('S', 2), now, w).score;
    expect(gap('workload')).toBeGreaterThan(gap('deadline'));
  });
});

describe('buildTasks', () => {
  it('includes tasks, leaves out plain events, and buckets by deadline', () => {
    const tasks = buildTasks([
      item({ end: '2026-12-28' }), item({ end: '2026-12-29' }), item({ end: '2027-01-03' }), item({ end: '2027-02-01' }), item({}),
      item({ end: '2026-12-30', completedAt: 1 }), item({ typeId: TYPE.event, end: '2026-12-29' }),
    ], types, now);
    expect(tasks.map((t) => t.bucket)).toEqual(['overdue', 'today', 'upcoming', 'later', 'nodate', 'completed']);
  });
  it('drops exams once they are over', () => {
    expect(buildTasks([item({ typeId: TYPE.exam, end: '2026-12-28' })], types, now)).toHaveLength(0);
    expect(buildTasks([item({ typeId: TYPE.exam, end: '2026-12-29' })], types, now)).toHaveLength(1);
  });
  it('shows only the next open occurrence of a repeating task', () => {
    const daily = item({ end: '2026-12-29', repeat: { freq: 'daily', interval: 1, weekdays: [], until: null }, done: { '2026-12-29': 5 } });
    const tasks = buildTasks([daily], types, now);
    expect(tasks.filter((t) => !t.done).map((t) => t.due)).toEqual(['2026-12-30']);
    expect(tasks.filter((t) => t.done).map((t) => t.occurrence)).toEqual(['2026-12-29']);
  });
  it('sorts by score, then due date', () => {
    const [a, b] = buildTasks([item({ title: 'later', end: '2027-01-20', size: 'S' }), item({ title: 'soon', end: '2026-12-30', size: 'L' })], types, now).sort(compareTasks('smart'));
    expect([a.item.title, b.item.title]).toEqual(['soon', 'later']);
  });
});

describe('the scenarios in the 2.0 brief', () => {
  const due = (days: number | null) => (days === null ? null : addDays(now.today, days));
  const made: [string, Size, number | null][] = [
    ['Science project', 'L', 1], ['English reading', 'S', 1], ['History project', 'L', 21], ['Maths homework', 'M', -1], ['Personal reminder', 'S', null],
  ];
  const tasks = buildTasks(made.map(([title, size, days]) => item({ title, size, end: due(days) })), types, now).sort(compareTasks('smart'));
  const find = (title: string) => tasks.find((t) => t.item.title === title)!;
  const labels = (title: string) => find(title).reasons.map((r) => r.text);

  it('a large project due tomorrow is urgent', () => { expect(find('Science project').level).toBe('high'); expect(labels('Science project')).toEqual(['Due tomorrow', 'Large workload']); });
  it('a small reading due tomorrow counts for less', () => { expect(find('English reading').score).toBeLessThan(find('Science project').score); expect(labels('English reading')).not.toContain('Large workload'); });
  it('a large project three weeks away waits', () => expect([find('History project').bucket, find('History project').level]).toEqual(['later', 'low']));
  it('something overdue says so and is listed as overdue', () => expect([find('Maths homework').bucket, labels('Maths homework')[0]]).toEqual(['overdue', 'Overdue by 1 day']));
  it('something without a date is unscheduled, not urgent', () => expect([find('Personal reminder').bucket, find('Personal reminder').level, find('Personal reminder').daysLeft]).toEqual(['nodate', 'low', null]));
  it('puts late work first, then what is urgent', () => expect(tasks.map((t) => t.item.title)).toEqual(['Maths homework', 'Science project', 'English reading', 'History project', 'Personal reminder']));
});
