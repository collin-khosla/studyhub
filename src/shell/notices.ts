import { useMemo } from 'react';
import { create } from 'zustand';
import { diffDays, fmtTime, toISO, toMinutes } from '@/core/dates';
import { usePrefs } from '@/core/preferences';
import { buildTasks, isOverdue } from '@/core/services/priority';
import { expand } from '@/core/services/recurrence';
import { TYPE } from '@/core/schema';
import { useNow } from '@/core/state/now';
import { useData, useItems } from '@/core/store';
import { openSettings, openTask, showOnCalendar } from './shellStore';

/** Notices are worked out from the data, never stored, so they can't go stale. */
export interface Notice { id: string; tone: 'alert' | 'warn' | 'info'; title: string; detail: string; /** Sooner first within a tone. */ when: number; open: () => void; startsIn?: number }

const KEY = 'studyhub.dismissed';
const load = (): string[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]; } catch { return []; } };
export const useDismissed = create<{ ids: string[] }>()(() => ({ ids: load() }));
export const dismissNotices = (ids: string[]) => {
  const next = [...new Set([...useDismissed.getState().ids, ...ids])].slice(-300);
  useDismissed.setState({ ids: next });
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* Shows again next time. */ }
};
export const LAST_BACKUP = 'studyhub.lastBackup';
export const lastBackup = () => { try { return Number(localStorage.getItem(LAST_BACKUP) ?? 0); } catch { return 0; } };

export function useNotices(): Notice[] {
  const items = useItems();
  const types = useData((s) => s.itemTypes);
  const now = useNow();
  const lead = usePrefs((p) => p.notifications.lead);
  const remindBackup = usePrefs((p) => p.notifications.backup);
  const timeFormat = usePrefs((p) => p.calendar.timeFormat);
  const dismissed = useDismissed((s) => s.ids);
  return useMemo(() => {
    const out: Notice[] = [];
    for (const t of buildTasks(items, types, now)) {
      if (t.done || !t.due) continue;
      const open = () => openTask(t.key);
      const id = `${t.key}/${t.due}`;
      if (isOverdue(t.due, t.dueTime, now)) out.push({ id: `${id}/late`, tone: 'alert', title: t.item.title, detail: t.reasons[0].text, when: t.daysLeft!, open });
      else if (t.daysLeft === 0) out.push({ id: `${id}/today`, tone: 'warn', title: t.item.title, detail: `Due today${t.dueTime ? ` at ${fmtTime(t.dueTime, timeFormat)}` : ''}`, when: 0, open });
      else if (t.item.typeId === TYPE.exam && t.daysLeft! <= 7) out.push({ id: `${id}/exam`, tone: 'warn', title: t.item.title, detail: `Exam in ${t.daysLeft} day${t.daysLeft === 1 ? '' : 's'}`, when: t.daysLeft!, open });
      else if (t.item.size === 'L' && t.daysLeft! <= 3) out.push({ id: `${id}/large`, tone: 'warn', title: t.item.title, detail: `Large, and due in ${t.daysLeft} day${t.daysLeft === 1 ? '' : 's'}`, when: t.daysLeft!, open });
    }
    for (const o of expand(items, now.today, now.today)) {
      if (types[o.item.typeId]?.tracksCompletion || !o.item.startTime || o.start !== now.today) continue;
      const startsIn = toMinutes(o.item.startTime) - toMinutes(now.time);
      if (startsIn >= 0 && startsIn <= Math.max(lead, 60))
        out.push({ id: `${o.key}/${now.today}/soon`, tone: 'info', title: o.item.title, detail: startsIn === 0 ? 'Starting now' : `Starts at ${fmtTime(o.item.startTime, timeFormat)}`, startsIn, when: startsIn, open: () => showOnCalendar(now.today) });
    }
    if (remindBackup && items.filter((i) => !i.sample).length >= 10) {
      const last = lastBackup();
      const days = last ? diffDays(toISO(new Date(last)), now.today) : null;
      if (days === null || days >= 30) out.push({ id: `backup/${now.today.slice(0, 7)}`, tone: 'info', title: 'Back up your work', detail: days === null ? 'You haven’t exported a backup yet.' : `Your last backup was ${days} days ago.`, when: 9999, open: () => openSettings('data') });
    }
    const rank = { alert: 0, warn: 1, info: 2 };
    return out.filter((n) => !dismissed.includes(n.id)).sort((a, b) => rank[a.tone] - rank[b.tone] || a.when - b.when);
  }, [items, types, now, lead, remindBackup, timeFormat, dismissed]);
}
