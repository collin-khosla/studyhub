import { addDays, addMonths, parseTime, toMinutes, weekday } from '../dates';
import { MAX_LOCATION, TYPE } from '../schema';
import type { ISODate, Item, Size, Subject, TimeHM } from '../types';
import { endAfter } from './schedule';

/** "Lab report due fri 5pm large #science" -> a structured draft. Unrecognised words stay in the title. */
export interface ParsedEntry {
  title: string;
  /** Only for something that runs past midnight. Otherwise it is all on the day it ends. */
  start: ISODate | null;
  end: ISODate | null;
  startTime: TimeHM | null;
  endTime: TimeHM | null;
  size: Size | null;
  priority: Item['priority'];
  subjectId: string | null;
  typeId: string | null;
  location: string;
  tags: string[];
}

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAY_RE = 'sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?';
const MONTH_RE = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const LEAD = '(?:(?:due|by|on|for)\\s+)?';
const SIZES: Record<string, Size> = { s: 'S', small: 'S', quick: 'S', m: 'M', medium: 'M', l: 'L', large: 'L', big: 'L' };

const upcoming = (month: number, day: number, today: ISODate): ISODate | null => {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const year = Number(today.slice(0, 4));
  const make = (y: number) => `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCMonth() !== month - 1) return null;
  return make(year) < today ? make(year + 1) : make(year);
};

export function quickParse(input: string, today: ISODate, subjects: Subject[]): ParsedEntry {
  const out: ParsedEntry = { title: '', start: null, end: null, startTime: null, endTime: null, size: null, priority: 'auto', subjectId: null, typeId: null, location: '', tags: [] };
  let text = ` ${input} `;
  const take = (re: RegExp, apply: (m: RegExpMatchArray) => boolean) => {
    const m = text.match(re);
    if (m && apply(m)) text = `${text.slice(0, m.index)} ${text.slice(m.index! + m[0].length)}`;
  };

  for (const m of text.matchAll(/\s#([\p{L}\d_-]+)/gu)) {
    const q = m[1].toLowerCase().replace(/[-_]/g, ' ');
    const hit = subjects.find((s) => s.name.toLowerCase().startsWith(q)) ?? subjects.find((s) => s.name.toLowerCase().split(' ').some((w) => w.startsWith(q)));
    if (hit && !out.subjectId) out.subjectId = hit.id;
    else out.tags.push(m[1]);
  }
  text = text.replace(/\s#[\p{L}\d_-]+/gu, ' ');

  take(/\s!(high|medium|med|low)(?=\s)/i, (m) => {
    const p = m[1].toLowerCase();
    out.priority = p === 'med' ? 'medium' : (p as ParsedEntry['priority']);
    return true;
  });

  const setDate = (d: ISODate | null) => (d ? ((out.end = d), true) : false);
  const tries: [RegExp, (m: RegExpMatchArray) => ISODate | null][] = [
    [new RegExp(`\\s${LEAD}(\\d{4}-\\d{2}-\\d{2})(?=\\s)`, 'i'), (m) => (Number.isNaN(Date.parse(m[1])) ? null : m[1])],
    [new RegExp(`\\s${LEAD}(today|tonight|tomorrow|tmrw|tmr)(?=\\s)`, 'i'), (m) => (/^to[dn]/i.test(m[1]) ? today : addDays(today, 1))],
    [new RegExp(`\\s${LEAD}in (\\d{1,2}|a) (day|week|month)s?(?=\\s)`, 'i'), (m) => {
      const n = m[1].toLowerCase() === 'a' ? 1 : Number(m[1]);
      return m[2].toLowerCase() === 'month' ? addMonths(today, n) : addDays(today, n * (m[2].toLowerCase() === 'week' ? 7 : 1));
    }],
    [new RegExp(`\\s${LEAD}next week(?=\\s)`, 'i'), () => addDays(today, 7)],
    [new RegExp(`\\s${LEAD}(${MONTH_RE})\\.? (\\d{1,2})(?:st|nd|rd|th)?(?=\\s)`, 'i'), (m) => upcoming(MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, Number(m[2]), today)],
    [new RegExp(`\\s${LEAD}(\\d{1,2})(?:st|nd|rd|th)? (${MONTH_RE})(?=\\s)`, 'i'), (m) => upcoming(MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, Number(m[1]), today)],
    [new RegExp(`\\s${LEAD}(next |this )?(${DAY_RE})(?=\\s)`, 'i'), (m) => {
      const target = DAYS.indexOf(m[2].slice(0, 3).toLowerCase());
      const ahead = (target - weekday(today) + 7) % 7 || 7;
      return addDays(today, m[1]?.trim().toLowerCase() === 'next' && ahead < 7 ? ahead + 7 : ahead);
    }],
  ];
  for (const [re, resolve] of tries) if (!out.end) take(re, (m) => setDate(resolve(m)));

  take(/\s(?:from |at |@ ?)?(\d{1,2}(?::\d{2})?)\s*(am|pm)?\s*(?:-|–|to)\s*(\d{1,2}(?::\d{2})?)\s*(am|pm)(?=\s)/i, (m) => {
    const end = parseTime(m[3] + m[4]);
    let start = parseTime(m[1] + (m[2] ?? m[4]));
    // "11-1pm" starts in the morning, and "11-1am" the night before.
    if (start && end && !m[2] && toMinutes(start) > toMinutes(end)) start = parseTime(m[1] + (/pm/i.test(m[4]) ? 'am' : 'pm'));
    if (!start || !end) return false;
    out.startTime = start;
    out.endTime = end;
    return true;
  });
  if (!out.startTime)
    take(/\s(?:at |by |@ ?)?(\d{1,2}(?::\d{2})?\s*(?:am|pm)|\d{1,2}:\d{2})(?=\s)/i, (m) => {
      const t = parseTime(m[1]);
      if (t) out.endTime = t;
      return !!t;
    });
  if ((out.startTime || out.endTime) && !out.end) out.end = today;
  // With a time to start from, "for 45 min" says when it ends. Without one it is just part of the title.
  if (!out.startTime && out.endTime && out.end)
    take(/\sfor (\d{1,3}(?:\.\d)?|an?) ?(minutes?|mins?|m|hours?|hrs?|h)(?=\s)/i, (m) => {
      const n = /^a/i.test(m[1]) ? 1 : Number(m[1]);
      const minutes = Math.round(/^h/i.test(m[2]) ? n * 60 : n);
      if (minutes < 1 || minutes >= 1440) return false;
      out.startTime = out.endTime;
      Object.assign(out, past(out.end!, out.startTime!, minutes));
      return true;
    });
  else if (out.startTime && out.endTime && out.end && toMinutes(out.endTime) <= toMinutes(out.startTime)) { out.start = out.end; out.end = addDays(out.end, 1); }

  // Sizes only count with a ~ or at the very end, so "Large numbers worksheet" keeps its title.
  take(/\s~(small|medium|large|big|quick|s|m|l)(?=\s)/i, (m) => ((out.size = SIZES[m[1].toLowerCase()]), true));
  if (!out.size) take(/\s(small|medium|large)\s*$/i, (m) => ((out.size = SIZES[m[1].toLowerCase()]), true));

  // What follows "@ " is a place, once dates and times are out of the way.
  take(/\s@\s+([^@]+?)\s*$/, (m) => ((out.location = m[1].replace(/\s+/g, ' ').slice(0, MAX_LOCATION)), true));

  out.title = text.replace(/\s+/g, ' ').trim().replace(/[\s,–-]+$/, '').replace(/\s(due|by|on|at)$/i, '');
  const lower = ` ${out.title.toLowerCase()} `;
  if (!out.subjectId) out.subjectId = subjects.find((s) => s.name !== 'Other' && lower.includes(` ${s.name.toLowerCase()} `))?.id ?? null;
  if (/\b(appointment|appt|dentist|orthodontist|optometrist|check-?up|eye exam|haircut)\b/.test(lower)) out.typeId = TYPE.appointment;
  else if (/\b(exam|midterm|final|test|quiz)\b/.test(lower) && !/\b(study|revise|review|prep)\b/.test(lower)) out.typeId = TYPE.exam;
  else if (/\b(homework|hw)\b/.test(lower)) out.typeId = TYPE.homework;
  else if (/\bproject\b/.test(lower)) out.typeId = TYPE.project;
  else if (/\b(essay|report|assignment|worksheet|problem set|lab)\b/.test(lower)) out.typeId = TYPE.assignment;
  else if (/\b(practice|rehearsal|club|game|training)\b/.test(lower)) out.typeId = TYPE.activity;
  else if (/\b(doctor|therapist|therapy|physio|counsel+or)\b/.test(lower)) out.typeId = TYPE.appointment;
  else if (out.startTime) out.typeId = TYPE.event;
  return out;
}

/** When something that starts then is over. The start date is only named when that is the next day. */
const past = (date: ISODate, startTime: TimeHM, minutes: number) => {
  const e = endAfter(date, startTime, minutes);
  return { start: e.end === date ? null : date, ...e };
};
/** A single clock time is a due time for tasks but a start time for events, which then last as long as is usual for them. */
export const entryTimes = (p: ParsedEntry, isTask: boolean, usual = 60): Pick<ParsedEntry, 'start' | 'end' | 'startTime' | 'endTime'> => {
  const { start, end, startTime, endTime } = p;
  return isTask || startTime || !endTime || !end ? { start, end, startTime, endTime } : { startTime: endTime, ...past(end, endTime, usual) };
};
