import { addDays, toISO } from '../dates';
import type { FocusSession, ISODate, Item, ItemType } from '../types';
import { EFFORT, type TaskView } from './priority';

export interface Completion { at: number; day: ISODate; item: Item; due: ISODate | null }
/** Every completion ever, including single occurrences of repeating tasks. */
export const completions = (tasks: TaskView[]): Completion[] =>
  tasks.filter((t) => t.doneAt !== null).map((t) => ({ at: t.doneAt!, day: toISO(new Date(t.doneAt!)), item: t.item, due: t.due }));

/** Share finished on or before the due date. Null when nothing had a deadline. */
export const onTimeRate = (list: Completion[]) => {
  const dated = list.filter((c) => c.due);
  return dated.length ? dated.filter((c) => c.day <= c.due!).length / dated.length : null;
};
export const within = (day: ISODate, from: ISODate, to: ISODate) => day >= from && day <= to;
export const sessionDay = (s: FocusSession) => toISO(new Date(s.startedAt));
export const minutesIn = (sessions: FocusSession[], from: ISODate, to: ISODate) =>
  sessions.filter((s) => within(sessionDay(s), from, to)).reduce((n, s) => n + s.minutes, 0);
export const effortOf = (tasks: TaskView[]) => tasks.reduce((n, t) => n + EFFORT[t.item.size ?? 'M'], 0);
export const fmtMinutes = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ''}`);

/** Consecutive slots ending today, each covering `size` days. */
export const slots = (today: ISODate, count: number, size: number) =>
  Array.from({ length: count }, (_, i) => { const to = addDays(today, -(count - 1 - i) * size); return { from: addDays(to, -(size - 1)), to }; });

/** Done versus everything that mattered this week: finished this week, or due by its end. */
export const weekProgress = (tasks: TaskView[], from: ISODate, to: ISODate) => {
  const done = completions(tasks).filter((c) => within(c.day, from, to)).length;
  const open = tasks.filter((t) => !t.done && t.due && t.due <= to).length;
  return { done, total: done + open };
};

export interface Activity { key: string; at: number; verb: string; title: string; table: 'items' | 'notes' | 'resources' | 'sessions'; id: string }
/** Worked out from timestamps the records already carry, so there is no separate log to keep in step. */
export function recentActivity(s: { items: Item[]; notes: { id: string; title: string; createdAt: number; updatedAt: number }[]; resources: { id: string; name: string; createdAt: number }[]; sessions: FocusSession[]; types: Record<string, ItemType> }, limit = 6): Activity[] {
  const out: Activity[] = [];
  for (const i of s.items) {
    const done = i.completedAt ?? Math.max(0, ...Object.values(i.done));
    if (done) out.push({ key: `${i.id}/done`, at: done, verb: 'Completed', title: i.title, table: 'items', id: i.id });
    else out.push({ key: `${i.id}/new`, at: i.createdAt, verb: 'Added', title: i.title, table: 'items', id: i.id });
  }
  for (const n of s.notes) out.push({ key: n.id, at: n.updatedAt, verb: n.updatedAt - n.createdAt < 60_000 ? 'Wrote' : 'Edited', title: n.title || 'Untitled note', table: 'notes', id: n.id });
  for (const r of s.resources) out.push({ key: r.id, at: r.createdAt, verb: 'Filed', title: r.name, table: 'resources', id: r.id });
  for (const f of s.sessions) out.push({ key: f.id, at: f.startedAt + f.minutes * 60_000, verb: 'Focused for', title: fmtMinutes(f.minutes), table: 'sessions', id: f.id });
  return out.sort((a, b) => b.at - a.at).slice(0, limit);
}
