import { addDays, addMonths, diffDays, startOfWeek } from '../dates';
import type { ISODate, Item, Recurrence } from '../types';

export interface Occurrence {
  key: string;
  item: Item;
  /** Date that identifies this occurrence within a repeating item. */
  date: ISODate;
  start: ISODate;
  end: ISODate;
  done: boolean;
}

export const anchorOf = (i: Item): ISODate | null => i.start ?? i.end;
const spanOf = (i: Item) => (i.start && i.end ? diffDays(i.start, i.end) : 0);

const make = (item: Item, date: ISODate, span: number): Occurrence => ({
  key: item.repeat ? `${item.id}@${date}` : item.id,
  item, date, start: date, end: addDays(date, span),
  done: item.repeat ? date in item.done : item.completedAt !== null,
});

/** Yields the raw dates of a rule from its anchor, skipping cheaply to `from`. */
function* ruleDates(anchor: ISODate, r: Recurrence, from: ISODate, to: ISODate): Generator<ISODate> {
  const last = r.until && r.until < to ? r.until : to;
  const gap = Math.max(0, diffDays(anchor, from));
  if (r.freq === 'daily') {
    for (let d = addDays(anchor, Math.floor(gap / r.interval) * r.interval); d <= last; d = addDays(d, r.interval)) yield d;
  } else if (r.freq === 'weekly') {
    const days = (r.weekdays.length ? [...r.weekdays] : [new Date(`${anchor}T00:00Z`).getUTCDay()]).sort((a, b) => a - b);
    const step = 7 * r.interval;
    const week0 = startOfWeek(anchor, 0);
    for (let w = addDays(week0, Math.floor(gap / step) * step); w <= last; w = addDays(w, step))
      for (const wd of days) {
        const d = addDays(w, wd);
        if (d >= anchor && d <= last) yield d;
      }
  } else {
    const months = r.freq === 'yearly' ? 12 * r.interval : r.interval;
    for (let k = Math.max(0, Math.floor(gap / 31 / months) - 1); ; k++) {
      const d = addMonths(anchor, k * months);
      if (d > last) return;
      yield d;
    }
  }
}

/** Every occurrence of one item that touches [from, to]. */
export function occurrencesOf(item: Item, from: ISODate, to: ISODate): Occurrence[] {
  const anchor = anchorOf(item);
  if (!anchor) return [];
  const span = spanOf(item);
  if (!item.repeat) return anchor <= to && addDays(anchor, span) >= from ? [make(item, anchor, span)] : [];
  const out: Occurrence[] = [];
  for (const d of ruleDates(anchor, item.repeat, addDays(from, -span), to))
    if (addDays(d, span) >= from && !item.skips.includes(d)) out.push(make(item, d, span));
  return out;
}

export const expand = (items: Item[], from: ISODate, to: ISODate) => items.flatMap((i) => occurrencesOf(i, from, to));

/** The occurrence To-Do should show: the earliest one still open, looking back two weeks at most. */
export function currentOccurrence(item: Item, today: ISODate): Occurrence | null {
  const all = occurrencesOf(item, addDays(today, -14), addDays(today, 400));
  return all.find((o) => !o.done) ?? null;
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const describeRepeat = (r: Recurrence): string => {
  const unit = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }[r.freq];
  const every = r.interval === 1 ? `Every ${unit}` : `Every ${r.interval} ${unit}s`;
  const weekdays = [...r.weekdays].sort((a, b) => a - b);
  if (r.freq === 'weekly' && weekdays.join() === '1,2,3,4,5') return r.interval === 1 ? 'Every weekday' : `${every} on weekdays`;
  return r.freq === 'weekly' && weekdays.length ? `${every} on ${weekdays.map((d) => DAY_NAMES[d]).join(', ')}` : every;
};
