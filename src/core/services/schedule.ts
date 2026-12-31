import { addDays, diffDays, toMinutes } from '../dates';
import type { ID, ISODate, Item, ItemType, TimeHM } from '../types';
import { occurrencesOf, type Occurrence } from './recurrence';

/** Lengths offered when something is scheduled, in minutes. */
export const LENGTHS = [15, 30, 45, 60, 90, 120, 180];
/** How long something without an end time is taken to last. */
export const ASSUMED = 60;
export const fmtLength = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ''}`);

type Timed = { start: ISODate | null; end: ISODate | null; startTime: TimeHM | null; endTime: TimeHM | null };
const clock = (minutes: number): TimeHM => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** The end of something that starts then and lasts this long. Runs into the next day when it has to. */
export const endAfter = (date: ISODate, startTime: TimeHM, minutes: number): { end: ISODate; endTime: TimeHM } => {
  const total = toMinutes(startTime) + minutes;
  return { end: addDays(date, Math.floor(total / 1440)), endTime: clock(total % 1440) };
};
/** Length on the clock, in minutes. Null without both times. */
export const lengthOf = (t: Timed): number | null => {
  if (!t.startTime || !t.endTime || !t.end) return null;
  const n = diffDays(t.start ?? t.end, t.end) * 1440 + toMinutes(t.endTime) - toMinutes(t.startTime);
  return n > 0 ? n : null;
};

/** Starts on one day and is over within 24 hours on the next, such as 11 PM to 1 AM. */
export const isOvernight = (o: Pick<Occurrence, 'start' | 'end' | 'item'>) =>
  !!o.item.startTime && !!o.item.endTime && diffDays(o.start, o.end) === 1 && toMinutes(o.item.endTime) <= toMinutes(o.item.startTime);

/** From and to, in minutes since the start of `origin`. Null for anything that has no time of day. */
const interval = (o: Pick<Occurrence, 'start' | 'end'>, startTime: TimeHM | null, endTime: TimeHM | null, origin: ISODate): [number, number] | null => {
  if (!startTime) return null;
  const from = diffDays(origin, o.start) * 1440 + toMinutes(startTime);
  const to = endTime ? diffDays(origin, o.end) * 1440 + toMinutes(endTime) : from + ASSUMED;
  return [from, Math.max(to, from + 1)];
};

/** What else is on at the same time. Deadlines don't count, because nobody has to be anywhere for them. */
export function clashes(items: Item[], types: Readonly<Record<ID, ItemType>>, draft: Timed, self?: ID): Occurrence[] {
  if (!draft.end || !draft.startTime) return [];
  const start = draft.start ?? draft.end;
  const mine = interval({ start, end: draft.end }, draft.startTime, draft.endTime, start)!;
  return items.flatMap((i) => {
    const type = types[i.typeId];
    if (i.id === self || !i.startTime || !type || (type.tracksCompletion && !type.expires)) return [];
    return occurrencesOf(i, start, draft.end!).filter((o) => {
      const theirs = interval(o, i.startTime, i.endTime, start)!;
      return !o.done && theirs[0] < mine[1] && mine[0] < theirs[1];
    });
  }).sort((a, b) => (a.start + a.item.startTime).localeCompare(b.start + b.item.startTime));
}

/** Which of these happen at the same time as another of them. Deadlines are left out, as above. */
export function overlapping(occs: Occurrence[], types: Readonly<Record<ID, ItemType>>): Set<string> {
  const out = new Set<string>();
  const timed = occs.filter((o) => { const t = types[o.item.typeId]; return o.item.startTime && !o.done && t && (!t.tracksCompletion || t.expires); });
  if (timed.length < 2) return out;
  const at = timed.map((o) => [o.key, ...interval(o, o.item.startTime, o.item.endTime, timed[0].start)!] as const).sort((a, b) => a[1] - b[1]);
  // In order of start, only the one that runs longest so far can reach into the next.
  let last = at[0];
  for (const x of at.slice(1)) {
    if (x[1] < last[2]) out.add(x[0]).add(last[0]);
    if (x[2] > last[2]) last = x;
  }
  return out;
}
