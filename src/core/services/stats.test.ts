import { describe, expect, it } from 'vitest';
import { defaultTypes } from '../schema';
import type { FocusSession, Item } from '../types';
import { checkPin, makePin, validPin } from './pin';
import { buildTasks } from './priority';
import { build } from './records';
import { completions, fmtMinutes, minutesIn, onTimeRate, recentActivity, slots, weekProgress } from './stats';

const types = Object.fromEntries(defaultTypes().map((t) => [t.id, t]));
const now = { today: '2026-03-11', time: '12:00' };
const at = (day: string) => new Date(`${day}T15:00`).getTime();
const item = (patch: Partial<Item>) => build('items', { title: 'Essay', typeId: 'type-assignment', end: '2026-03-10', ...patch });
const tasksOf = (items: Item[]) => buildTasks(items, types, now);

describe('stats', () => {
  it('counts work as on time through the end of its due day', () => {
    const done = completions(tasksOf([
      item({ completedAt: at('2026-03-10') }),
      item({ completedAt: at('2026-03-11') }),
      item({ end: null, completedAt: at('2026-03-11') }),
    ]));
    expect(done).toHaveLength(3);
    expect(onTimeRate(done)).toBe(0.5);
    expect(onTimeRate([])).toBeNull();
  });
  it('measures a week by what was finished plus what is still due, overdue included', () => {
    const tasks = tasksOf([item({ completedAt: at('2026-03-09') }), item({}), item({ end: '2026-03-14' }), item({ end: '2026-03-20' })]);
    expect(weekProgress(tasks, '2026-03-08', '2026-03-14')).toEqual({ done: 1, total: 3 });
  });
  it('splits time into slots with no gaps or overlaps', () => {
    expect(slots('2026-03-11', 2, 7)).toEqual([{ from: '2026-02-26', to: '2026-03-04' }, { from: '2026-03-05', to: '2026-03-11' }]);
    expect(slots('2026-03-11', 1, 1)).toEqual([{ from: '2026-03-11', to: '2026-03-11' }]);
  });
  it('adds up focus time by local day', () => {
    const session = (day: string, minutes: number): FocusSession => build('sessions', { startedAt: at(day), minutes });
    expect(minutesIn([session('2026-03-10', 25), session('2026-03-11', 50), session('2026-03-12', 5)], '2026-03-10', '2026-03-11')).toBe(75);
    expect([fmtMinutes(45), fmtMinutes(60), fmtMinutes(95)]).toEqual(['45 min', '1 hr', '1 hr 35 min']);
  });
  it('lists the newest activity first', () => {
    const note = build('notes', { title: 'Cells' });
    const list = recentActivity({ items: [item({ createdAt: 1, completedAt: note.updatedAt + 5 })], notes: [note], resources: [], sessions: [], types }, 5);
    expect(list.map((a) => a.verb)).toEqual(['Completed', 'Wrote']);
  });
});

describe('PIN', () => {
  it('accepts only the same digits, and stores neither the PIN nor a repeatable hash', async () => {
    const a = await makePin('2580');
    const b = await makePin('2580');
    expect(await checkPin('2580', a)).toBe(true);
    expect(await checkPin('2581', a)).toBe(false);
    expect(a.hash).not.toBe(b.hash);
    expect(JSON.stringify(a)).not.toContain('2580');
    expect([validPin('123'), validPin('12a4'), validPin('1234'), validPin('123456789')]).toEqual([false, false, true, false]);
  });
});
