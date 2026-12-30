import { addDays, diffDays, fmt, fmtRelative } from '../dates';
import type { ISODate, Item, ItemType, Size, TimeHM } from '../types';
import { currentOccurrence, occurrencesOf } from './recurrence';

/**
 * Priority = deadline points + workload points, out of 100.
 *
 * Deadline points rise as the due date gets closer. Workload points rise as the
 * time left shrinks below the lead time a task of that size deserves. So a large
 * assignment climbs the list about a week out, while a small one can wait until
 * the day before. Both numbers are shown to the user in "Why this rank".
 */
export type Weighting = 'deadline' | 'balanced' | 'workload';
export type Level = 'high' | 'medium' | 'low';
export type Bucket = 'overdue' | 'today' | 'upcoming' | 'later' | 'nodate' | 'completed';

export const LEAD_DAYS: Record<Size, number> = { S: 1, M: 3, L: 7 };
export const SIZE_LABEL: Record<Size, string> = { S: 'Small', M: 'Medium', L: 'Large' };
/** Relative effort, used to total up a workload. */
export const EFFORT: Record<Size, number> = { S: 1, M: 2, L: 4 };
const HEFT: Record<Size, number> = { S: 0.35, M: 0.7, L: 1 };
const DEADLINE_SHARE: Record<Weighting, number> = { deadline: 75, balanced: 60, workload: 45 };

export interface Reason { tone: 'alert' | 'warn' | 'info'; text: string }
export interface Rank {
  score: number;
  level: Level;
  deadlinePoints: number;
  workloadPoints: number;
  reasons: Reason[];
  explanation: string;
}

export interface RankInput {
  size: Size | null;
  priority: Item['priority'];
  start: ISODate | null;
  due: ISODate | null;
  dueTime: TimeHM | null;
  createdAt: number;
}
export interface Now { today: ISODate; time: TimeHM }

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const levelOf = (score: number): Level => (score >= 70 ? 'high' : score >= 45 ? 'medium' : 'low');

export const isOverdue = (due: ISODate | null, dueTime: TimeHM | null, now: Now) =>
  !!due && (due < now.today || (due === now.today && !!dueTime && dueTime < now.time));

export function rank(t: RankInput, now: Now, weighting: Weighting = 'balanced'): Rank {
  const size = t.size ?? 'M';
  const reasons: Reason[] = [];
  let deadlinePoints: number;
  let workloadPoints: number;
  let explanation: string;

  if (!t.due) {
    // Undated tasks never outrank a real deadline, but drift upward so they are not forgotten.
    const weeks = Math.max(0, Math.floor((new Date(`${now.today}T12:00`).getTime() - t.createdAt) / 604_800_000));
    workloadPoints = { S: 10, M: 14, L: 18 }[size];
    deadlinePoints = Math.min(10, weeks);
    explanation = 'There is no deadline, so this sits below dated work and rises slowly the longer it waits.';
  } else {
    const days = diffDays(now.today, t.due);
    const lead = LEAD_DAYS[size];
    const share = DEADLINE_SHARE[weighting];
    if (isOverdue(t.due, t.dueTime, now)) {
      const late = -days;
      reasons.push({ tone: 'alert', text: late > 0 ? `Overdue by ${plural(late, 'day')}` : 'Overdue' });
      deadlinePoints = share;
      workloadPoints = Math.round((100 - share) * HEFT[size]);
      explanation = 'The deadline has passed. Finish it, or move the date if it changed.';
    } else {
      deadlinePoints = Math.round(share / (1 + days / 3));
      workloadPoints = Math.round((100 - share) * Math.min(1, lead / (days + 1)) * HEFT[size]);
      if (days === 0) reasons.push({ tone: 'alert', text: 'Due today' });
      else if (days === 1) reasons.push({ tone: 'warn', text: 'Due tomorrow' });
      else if (days <= Math.max(lead, 3)) reasons.push({ tone: 'warn', text: 'Approaching deadline' });
      const leadText = `${SIZE_LABEL[size]} work deserves about ${plural(lead, 'day')}`;
      const leftText = days === 0 ? 'this is due today' : `this one has ${days}`;
      explanation = `${leadText}, and ${leftText}.${days > lead ? ' There is room to wait.' : ''}`;
      // When start and due are the same day it is a fixed date (an exam), not work that opens later.
      if (t.start && t.start > now.today && t.start < t.due) {
        deadlinePoints = Math.round(deadlinePoints / 2);
        workloadPoints = Math.round(workloadPoints / 2);
        reasons.push({ tone: 'info', text: `Starts ${fmtRelative(t.start, now.today).replace('Tomorrow', 'tomorrow')}` });
        explanation += ' It has not started yet, so it counts for half.';
      }
    }
  }
  if (size === 'L') reasons.push({ tone: 'info', text: 'Large workload' });

  let score = deadlinePoints + workloadPoints;
  if (t.priority !== 'auto') {
    // A manual choice always wins on level; the score still orders tasks inside that level.
    const band = { high: [70, 100], medium: [45, 69], low: [0, 44] }[t.priority];
    score = Math.round(band[0] + (score / 100) * (band[1] - band[0]));
    explanation = `You set this to ${t.priority} priority. ${explanation}`;
    reasons.push({ tone: 'info', text: `Set to ${t.priority}` });
  }
  return { score, level: levelOf(score), deadlinePoints, workloadPoints, reasons, explanation };
}

export interface TaskView extends Rank {
  key: string;
  item: Item;
  /** Occurrence date for repeating tasks, otherwise null. */
  occurrence: ISODate | null;
  start: ISODate | null;
  due: ISODate | null;
  dueTime: TimeHM | null;
  done: boolean;
  doneAt: number | null;
  daysLeft: number | null;
  bucket: Bucket;
}

export const bucketOf = (due: ISODate | null, dueTime: TimeHM | null, now: Now): Bucket => {
  if (!due) return 'nodate';
  if (isOverdue(due, dueTime, now)) return 'overdue';
  const d = diffDays(now.today, due);
  return d === 0 ? 'today' : d <= 7 ? 'upcoming' : 'later';
};

/** The moment that matters: when an exam starts, or when an assignment is due. */
export const clockOf = (i: Item) => i.startTime ?? i.endTime;

const view = (item: Item, occurrence: ISODate | null, start: ISODate | null, due: ISODate | null, doneAt: number | null, now: Now, w: Weighting): TaskView => {
  const dueTime = clockOf(item);
  return {
    ...rank({ size: item.size, priority: item.priority, start, due, dueTime, createdAt: item.createdAt }, now, w),
    key: occurrence ? `${item.id}@${occurrence}` : item.id,
    item, occurrence, start, due, dueTime, done: doneAt !== null, doneAt,
    daysLeft: due ? diffDays(now.today, due) : null,
    bucket: doneAt !== null ? 'completed' : bucketOf(due, dueTime, now),
  };
};

/** Turns shared items into the To-Do list. The single place that decides what counts as a task. */
export function buildTasks(items: Item[], types: Record<string, ItemType>, now: Now, weighting: Weighting = 'balanced'): TaskView[] {
  const out: TaskView[] = [];
  for (const item of items) {
    const type = types[item.typeId];
    if (type && !type.tracksCompletion) continue;
    if (item.repeat) {
      const next = currentOccurrence(item, now.today);
      if (next && !(type?.expires && next.end < now.today)) out.push(view(item, next.date, next.start, next.end, null, now, weighting));
      for (const [date, at] of Object.entries(item.done)) {
        const occ = occurrencesOf(item, date, date).find((o) => o.date === date);
        out.push(view(item, date, date, occ?.end ?? date, at, now, weighting));
      }
    } else {
      if (type?.expires && item.end && item.end < now.today && item.completedAt === null) continue;
      out.push(view(item, null, item.start, item.end, item.completedAt, now, weighting));
    }
  }
  return out;
}

export type TaskSort = 'smart' | 'due' | 'size' | 'title' | 'created';
const FAR = '9999-12-31';
export const compareTasks = (sort: TaskSort) => (a: TaskView, b: TaskView): number => {
  const due = (a.due ?? FAR).localeCompare(b.due ?? FAR) || (a.dueTime ?? '99').localeCompare(b.dueTime ?? '99');
  const effort = EFFORT[b.item.size ?? 'M'] - EFFORT[a.item.size ?? 'M'];
  if (sort === 'smart') return b.score - a.score || due || a.item.title.localeCompare(b.item.title);
  if (sort === 'due') return due || b.score - a.score;
  if (sort === 'size') return effort || due;
  if (sort === 'title') return a.item.title.localeCompare(b.item.title);
  return b.item.createdAt - a.item.createdAt;
};

export const dueLabel = (due: ISODate | null, today: ISODate) => {
  if (!due) return 'No deadline';
  const d = diffDays(today, due);
  if (d < -6 || d > 6) return fmt(due, { month: 'short', day: 'numeric', ...(due.slice(0, 4) !== today.slice(0, 4) && { year: 'numeric' }) });
  if (d < -1) return `${fmt(due, { weekday: 'short' })}, ${-d} days ago`;
  return fmtRelative(due, today);
};
export const nextWeekRange = (today: ISODate) => [today, addDays(today, 6)] as const;
