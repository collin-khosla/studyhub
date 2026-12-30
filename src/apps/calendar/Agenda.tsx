import { CalendarSearch, CalendarX2, Flag, Play } from 'lucide-react';
import { useMemo, useState } from 'react';
import { addDays, dayOfMonth, fmt, fmtTime, range } from '@/core/dates';
import { usePrefs } from '@/core/preferences';
import { expand, type Occurrence } from '@/core/services/recurrence';
import { search } from '@/core/services/search';
import { useNow } from '@/core/state/now';
import { useData } from '@/core/store';
import type { ISODate } from '@/core/types';
import { toggleDone } from '@/features/itemActions';
import { Button, Checkbox, cx, Empty, tone } from '@/ui';
import { useColor, useOccurrences, useVisibleItems, type CalendarActions } from './model';

export function AgendaRow({ occ, day, actions }: { occ: Occurrence; day: ISODate; actions: CalendarActions }) {
  const color = useColor();
  const mode = usePrefs((p) => p.calendar.timeFormat);
  const type = useData((s) => s.itemTypes[occ.item.typeId]);
  const subject = useData((s) => s.subjects[occ.item.subjectId ?? '']);
  const task = type?.tracksCompletion ?? true;
  const { startTime, endTime } = occ.item;
  const range = occ.start !== occ.end;
  const note = task && !startTime
    ? day === occ.end ? `Due${endTime ? ` ${fmtTime(endTime, mode)}` : ''}` : `${day === occ.start ? 'Assigned, ' : ''}due ${fmt(occ.end, { weekday: 'short', month: 'short', day: 'numeric' })}`
    : range ? `Until ${fmt(occ.end, { weekday: 'short', month: 'short', day: 'numeric' })}` : startTime ? `${fmtTime(startTime, mode)}${endTime ? ` to ${fmtTime(endTime, mode)}` : ''}` : 'All day';
  return (
    <li className={cx('ag-row tone', occ.done && 'done')} style={tone(color(occ.item))}>
      {task ? <Checkbox checked={occ.done} label={`${occ.done ? 'Reopen' : 'Complete'} ${occ.item.title}`} onChange={(v) => toggleDone(occ.item, v, occ.item.repeat ? occ.date : null)} /> : <span className="ag-bar" aria-hidden />}
      <button type="button" onClick={(e) => actions.open(occ, e.currentTarget)}>
        <strong className="truncate">{occ.item.title}</strong>
        <small>{task && range && (day === occ.end ? <Flag size={11} fill="currentColor" aria-hidden /> : <Play size={10} aria-hidden />)}<span>{note}</span>{subject?.deletedAt === null && <span>{subject.name}</span>}<span>{type?.name}</span></small>
      </button>
    </li>
  );
}

const DayGroup = ({ day, rows, today, actions }: { day: ISODate; rows: Occurrence[]; today: ISODate; actions: CalendarActions }) => (
  <section className="ag-day">
    <button type="button" className={cx('ag-date', day === today && 'today')} onClick={() => actions.goDay(day)}><b className="num">{dayOfMonth(day)}</b> <span>{fmt(day, { weekday: 'short' })}<br />{fmt(day, { month: 'short' })}</span><span className="sr-only">, open day</span></button>
    <ul>{rows.map((o) => <AgendaRow key={o.key} occ={o} day={day} actions={actions} />)}</ul>
  </section>
);
const byTime = (a: Occurrence, b: Occurrence) => (a.item.startTime ?? '').localeCompare(b.item.startTime ?? '');

export function Agenda({ date, actions }: { date: ISODate; actions: CalendarActions }) {
  const { today } = useNow();
  const [span, setSpan] = useState(30);
  const occs = useOccurrences(date, addDays(date, span - 1));
  // A range appears on the day it is assigned and the day it is due, not on every day between.
  const groups = useMemo(() => range(date, span).map((d) => ({ d, rows: occs.filter((o) => o.end === d || o.start === d || (d === date && o.start < d)).sort(byTime) })).filter((g) => g.rows.length), [occs, date, span]);
  return (
    <div className="agenda" tabIndex={0} role="region" aria-label="Agenda">
      {groups.map((g) => <DayGroup key={g.d} day={g.d} rows={g.rows} today={today} actions={actions} />)}
      {!groups.length && <Empty icon={CalendarX2} title="Nothing scheduled">There’s nothing in the {span} days from {fmt(date, { month: 'long', day: 'numeric' })}.</Empty>}
      <div className="ag-more"><Button onClick={() => setSpan((s) => s + 30)}>Show the next 30 days</Button></div>
    </div>
  );
}

export function SearchResults({ query, actions }: { query: string; actions: CalendarActions }) {
  const { today } = useNow();
  const state = useData();
  const visible = useVisibleItems();
  const groups = useMemo(() => {
    const ids = new Set(search(state, query, 400).filter((h) => h.table === 'items').map((h) => h.id));
    const map = new Map<ISODate, Occurrence[]>();
    for (const i of visible.filter((x) => ids.has(x.id))) {
      const all = i.repeat ? expand([i], today, addDays(today, 400)).slice(0, 1) : expand([i], '1900-01-01', '2999-12-31');
      for (const o of all) map.set(o.end, [...(map.get(o.end) ?? []), o]);
    }
    return [...map].sort(([a], [b]) => a.localeCompare(b));
  }, [state, visible, query, today]);
  return (
    <div className="agenda" tabIndex={0} role="region" aria-label="Search results">
      {groups.map(([d, rows]) => <DayGroup key={d} day={d} rows={rows} today={today} actions={actions} />)}
      {!groups.length && <Empty icon={CalendarSearch} title={`No dated items match “${query}”`}>Try fewer words, or check the filters on the left.</Empty>}
    </div>
  );
}
