import type { ISODate, TimeHM } from './types';

/* Date-only arithmetic runs in UTC so daylight-saving changes can never shift a day. */
const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, '0');
const utc = (iso: ISODate) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const fromUtc = (ms: number): ISODate => new Date(ms).toISOString().slice(0, 10);

export const isISODate = (v: unknown): v is ISODate =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(utc(v)) && fromUtc(utc(v)) === v;
export const isTime = (v: unknown): v is TimeHM => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

export const toISO = (d: Date): ISODate => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Local noon, which is safe to hand to Intl formatters. */
export const toDate = (iso: ISODate): Date => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
};
export const todayISO = () => toISO(new Date());
export const addDays = (iso: ISODate, n: number): ISODate => fromUtc(utc(iso) + n * DAY);
/** b - a in whole days. */
export const diffDays = (a: ISODate, b: ISODate) => Math.round((utc(b) - utc(a)) / DAY);
export const weekday = (iso: ISODate) => new Date(utc(iso)).getUTCDay();
export const dayOfMonth = (iso: ISODate) => Number(iso.slice(8));
export const monthOf = (iso: ISODate) => iso.slice(0, 7);
export const startOfMonth = (iso: ISODate): ISODate => `${iso.slice(0, 7)}-01`;
export const startOfWeek = (iso: ISODate, weekStart: number) => addDays(iso, -((weekday(iso) - weekStart + 7) % 7));
/** Same day n months later, clamped to the end of shorter months. */
export const addMonths = (iso: ISODate, n: number): ISODate => {
  const [y, m, d] = iso.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return fromUtc(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d, last)));
};
export const range = (from: ISODate, days: number) => Array.from({ length: days }, (_, i) => addDays(from, i));
export const isoWeek = (iso: ISODate) => {
  const thursday = addDays(iso, 3 - ((weekday(iso) + 6) % 7));
  return 1 + Math.floor(diffDays(`${thursday.slice(0, 4)}-01-01`, thursday) / 7);
};

export const toMinutes = (t: TimeHM) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
export const fromMinutes = (m: number): TimeHM => {
  const c = Math.max(0, Math.min(1439, Math.round(m)));
  return `${pad(Math.floor(c / 60))}:${pad(c % 60)}`;
};
export const nowTime = (d = new Date()): TimeHM => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

const fmtCache = new Map<string, Intl.DateTimeFormat>();
export const fmt = (iso: ISODate, options: Intl.DateTimeFormatOptions) => {
  const key = JSON.stringify(options);
  let f = fmtCache.get(key);
  if (!f) fmtCache.set(key, (f = new Intl.DateTimeFormat(undefined, options)));
  return f.format(toDate(iso));
};
export const fmtTime = (t: TimeHM, mode: '12' | '24') => {
  if (mode === '24') return t;
  const h = Number(t.slice(0, 2));
  const m = t.slice(3);
  return `${h % 12 || 12}${m === '00' ? '' : `:${m}`} ${h < 12 ? 'AM' : 'PM'}`;
};
export const fmtShort = (iso: ISODate) =>
  fmt(iso, { month: 'short', day: 'numeric', ...(iso.slice(0, 4) !== todayISO().slice(0, 4) && { year: 'numeric' }) });
/** "Today", "Tomorrow", "Fri" within a week, otherwise "Jan 14". */
export const fmtRelative = (iso: ISODate, today: ISODate) => {
  const d = diffDays(today, iso);
  if (d === 0) return 'Today';
  if (d === 1) return 'Tomorrow';
  if (d === -1) return 'Yesterday';
  if (d > 1 && d < 7) return fmt(iso, { weekday: 'long' });
  return fmt(iso, { weekday: 'short', month: 'short', day: 'numeric' });
};
export const fmtAgo = (ms: number, now = Date.now()) => {
  const min = Math.round((now - ms) / 60_000);
  if (min < 1) return 'Just now';
  if (min < 60) return `${min} min ago`;
  if (min < 24 * 60) return `${Math.round(min / 60)} hr ago`;
  return fmtRelative(toISO(new Date(ms)), toISO(new Date(now)));
};

/** Reads what people actually type: "5", "5pm", "5:30 pm", "17:30", "0930". */
export const parseTime = (raw: string): TimeHM | null => {
  const m = raw.trim().toLowerCase().match(/^(\d{1,2})(?::?(\d{2}))?\s*(a|p|am|pm|a\.m\.|p\.m\.)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  const half = m[3]?.[0];
  if (min > 59 || h > 23 || (half && (h < 1 || h > 12))) return null;
  if (half === 'p' && h < 12) h += 12;
  if (half === 'a' && h === 12) h = 0;
  // A bare 1-6 almost always means the afternoon for a student.
  if (!half && !m[2] && h >= 1 && h <= 6) h += 12;
  return `${pad(h)}:${pad(min)}`;
};
