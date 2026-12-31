import { useMemo } from 'react';
import { create } from 'zustand';
import { addDays, diffDays, fmtRelative, fmtTime, toISO } from '@/core/dates';
import { storageKey } from '@/core/env';
import { usePrefs } from '@/core/preferences';
import { buildTasks, isOverdue, type TaskView } from '@/core/services/priority';
import { occurrencesOf } from '@/core/services/recurrence';
import { daysAhead, leadOf, minutesUntil, reminderDue } from '@/core/services/reminders';
import { TYPE } from '@/core/schema';
import { useNow } from '@/core/state/now';
import { useData, useItems, useNotes, useResources, useStorage } from '@/core/store';
import { lastBackup } from '@/features/backup';
import { openSettings, openTask, showItem } from './shellStore';

/** Notices are worked out from the data, never stored, so they can't go stale. */
export interface Notice { id: string; tone: 'alert' | 'warn' | 'info'; title: string; detail: string; /** Sooner first within a tone. */ when: number; open: () => void; /** Set once its reminder time has come, so it can be sent as a notification. Names the moment, so it is sent once. */ remind?: string }

const KEY = storageKey('dismissed');
const load = (): string[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]; } catch { return []; } };
export const useDismissed = create<{ ids: string[] }>()(() => ({ ids: load() }));
export const dismissNotices = (ids: string[]) => {
  const next = [...new Set([...useDismissed.getState().ids, ...ids])].slice(-300);
  useDismissed.setState({ ids: next });
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* Shows again next time. */ }
};

export const resetDismissed = () => { useDismissed.setState({ ids: [] }); try { localStorage.removeItem(KEY); } catch { /* Nothing was stored. */ } };

/** Whether the browser promised to keep this site's data. Null until it answers. */
const useProtected = create<{ value: boolean | null }>()(() => ({ value: null }));
void globalThis.navigator?.storage?.persisted?.().then((value) => useProtected.setState({ value }), () => {});
export const setProtected = (value: boolean) => useProtected.setState({ value });

export function useNotices(): Notice[] {
  const items = useItems(), resources = useResources(), notes = useNotes();
  const unprotected = useProtected((s) => s.value === false);
  const stored = useStorage((s) => s.kind === 'indexeddb');
  const types = useData((s) => s.itemTypes);
  const now = useNow();
  const lead = usePrefs((p) => p.notifications.lead);
  const remindBackup = usePrefs((p) => p.notifications.backup);
  const timeFormat = usePrefs((p) => p.calendar.timeFormat);
  const dismissed = useDismissed((s) => s.ids);
  return useMemo(() => {
    const out: Notice[] = [];
    const reminds = (t: TaskView) => { const n = leadOf(t.item.reminder, lead); return n !== null && t.dueTime && reminderDue(now, t.due!, t.dueTime, n) ? `${t.key}/${t.due}T${t.dueTime}` : undefined; };
    for (const t of buildTasks(items, types, now)) {
      if (t.done || !t.due) continue;
      const open = () => openTask(t.key);
      const id = `${t.key}/${t.due}`;
      if (isOverdue(t.due, t.dueTime, now)) out.push({ id: `${id}/late`, tone: 'alert', title: t.item.title, detail: t.reasons[0].text, when: t.daysLeft!, open });
      else if (t.daysLeft === 0) out.push({ id: `${id}/today`, tone: 'warn', title: t.item.title, detail: `Due today${t.dueTime ? ` at ${fmtTime(t.dueTime, timeFormat)}` : ''}`, when: 0, open, remind: reminds(t) });
      else if (t.item.typeId === TYPE.exam && t.daysLeft! <= 7) out.push({ id: `${id}/exam`, tone: 'warn', title: t.item.title, detail: `Exam in ${t.daysLeft} day${t.daysLeft === 1 ? '' : 's'}`, when: t.daysLeft!, open, remind: reminds(t) });
      else if (t.item.size === 'L' && t.daysLeft! <= 3) out.push({ id: `${id}/large`, tone: 'warn', title: t.item.title, detail: `Large, and due in ${t.daysLeft} day${t.daysLeft === 1 ? '' : 's'}`, when: t.daysLeft!, open });
    }
    for (const item of items) {
      const at = item.startTime, notice = leadOf(item.reminder, lead);
      if (types[item.typeId]?.tracksCompletion || !at || notice === null) continue;
      for (const o of occurrencesOf(item, now.today, addDays(now.today, daysAhead(item, lead)))) {
        if (o.start < now.today) continue;
        const left = minutesUntil(now, o.start, at), remind = reminderDue(now, o.start, at, notice);
        // The bell also lists whatever starts within the hour, whether or not its reminder is due yet.
        if (left < 0 || (!remind && left > 60)) continue;
        const starts = o.start === now.today ? `Starts at ${fmtTime(at, timeFormat)}` : `${fmtRelative(o.start, now.today)} at ${fmtTime(at, timeFormat)}`;
        out.push({ id: `${o.key}/${o.start}T${at}/soon`, tone: 'info', title: item.title, detail: [left === 0 ? 'Starting now' : starts, item.location].filter(Boolean).join(' · '), when: left, remind: remind ? `${o.key}/${o.start}T${at}` : undefined, open: () => showItem(item.id, o.date) });
      }
    }
    const own = [...items, ...notes, ...resources].filter((r) => !r.sample).length;
    // Once there is something to lose, explain the browser's cleanup and offer to opt out. Never asked for silently.
    if (unprotected && stored && own >= 5) out.push({ id: 'protect', tone: 'info', title: 'Protect your work from cleanup', detail: 'Browsers can clear stored data when the disk fills up. You can ask this one not to.', when: 9998, open: () => openSettings('data') });
    if (remindBackup && stored && own >= 10) {
      const last = lastBackup();
      const days = last ? diffDays(toISO(new Date(last)), now.today) : null;
      if (days === null || days >= 30) out.push({ id: `backup/${now.today.slice(0, 7)}`, tone: 'info', title: 'Back up your work', detail: days === null ? 'You haven’t exported a backup yet.' : `Your last backup was ${days} days ago.`, when: 9999, open: () => openSettings('data') });
    }
    const rank = { alert: 0, warn: 1, info: 2 };
    return out.filter((n) => !dismissed.includes(n.id)).sort((a, b) => rank[a.tone] - rank[b.tone] || a.when - b.when);
  }, [items, notes, resources, types, now, lead, remindBackup, timeFormat, dismissed, unprotected, stored]);
}
