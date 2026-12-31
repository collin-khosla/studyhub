import { addDays } from '../dates';
import type { ISODate, Item, Reminder, TimeHM } from '../types';
import type { Now } from './priority';

/** Choices for a single item, in minutes before it starts. */
export const REMINDERS = [0, 5, 10, 15, 30, 60, 120, 1440, 2880, 10_080];
export const fmtReminder = (m: number) => {
  if (m === 0) return 'When it starts';
  const [n, unit] = m % 10_080 === 0 ? [m / 10_080, 'week'] : m % 1440 === 0 ? [m / 1440, 'day'] : m % 60 === 0 ? [m / 60, 'hour'] : [m, 'min'];
  return `${n} ${unit}${n === 1 || unit === 'min' ? '' : 's'} before`;
};

/** Minutes of notice an item gets. Null means none. */
export const leadOf = (reminder: Reminder, fallback: number): number | null => (reminder === 'off' ? null : reminder === 'default' ? fallback : reminder);

const moment = (date: ISODate, time: TimeHM) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, Number(time.slice(0, 2)), Number(time.slice(3))).getTime();
};
/** Real minutes until a time on this device's clock, so the hour that daylight saving adds or takes is counted. */
export const minutesUntil = (now: Now, date: ISODate, time: TimeHM) => Math.round((moment(date, time) - moment(now.today, now.time)) / 60_000);

/** Whether it is time to say something about what starts then. */
export function reminderDue(now: Now, date: ISODate, time: TimeHM, lead: number): boolean {
  const left = minutesUntil(now, date, time);
  if (left < 0) return false;
  // "A day before 3 PM" means 3 PM the day before, even on the night the clocks change.
  if (lead > 0 && lead % 1440 === 0) {
    const from = addDays(date, -lead / 1440);
    return now.today > from || (now.today === from && now.time >= time);
  }
  return left <= lead;
}
/** How many days ahead an item has to be looked for, so that an early reminder isn't missed. */
export const daysAhead = (item: Pick<Item, 'reminder'>, fallback: number) => Math.max(1, Math.ceil((leadOf(item.reminder, fallback) ?? 0) / 1440));
