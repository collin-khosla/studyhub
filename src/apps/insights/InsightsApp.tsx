import { ChartNoAxesColumn, Table2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { addDays, dayOfMonth, fmt, range } from '@/core/dates';
import { buildTasks } from '@/core/services/priority';
import { completions, effortOf, fmtMinutes, minutesIn, onTimeRate, sessionDay, slots, within } from '@/core/services/stats';
import { useNow } from '@/core/state/now';
import { useData, useItems, useSessions, useSubjects } from '@/core/store';
import { openApp } from '@/shell/shellStore';
import { Button, cx, Dot, Empty, IconButton, Segmented } from '@/ui';
import { Columns, type Column } from './Columns';
import './insights.css';

type Span = '14' | '28' | '84';
const short = (d: string) => fmt(d, { month: 'short', day: 'numeric' });

function Delta({ now, before, format }: { now: number; before: number; format: (n: number) => string }) {
  if (!before) return <dd className="note">No earlier data yet</dd>;
  const d = now - before;
  return <dd className={cx('note', d > 0 && 'up')}>{d === 0 ? 'Same as the period before' : `${format(Math.abs(d))} ${d > 0 ? 'more' : 'less'} than the period before`}</dd>;
}
const DataTable = ({ data, unit, format }: { data: Column[]; unit: string; format: (n: number) => string }) => (
  <div className="data-table"><table><thead><tr><th scope="col">Date</th><th scope="col">{unit}</th></tr></thead><tbody>{data.map((d) => <tr key={d.key}><th scope="row">{d.full}</th><td className="tabular">{format(d.value)}</td></tr>)}</tbody></table></div>
);

export default function InsightsApp() {
  const items = useItems(), sessions = useSessions(), subjects = useSubjects();
  const types = useData((s) => s.itemTypes);
  const now = useNow();
  const { today } = now;
  const [span, setSpan] = useState<Span>('28');
  const [tables, setTables] = useState(false);
  const days = Number(span);
  const from = addDays(today, -(days - 1));
  const tasks = useMemo(() => buildTasks(items, types, now), [items, types, now]);
  const done = useMemo(() => completions(tasks), [tasks]);
  const inSpan = done.filter((c) => within(c.day, from, today));
  const earlier = done.filter((c) => within(c.day, addDays(from, -days), addDays(from, -1)));
  const rate = onTimeRate(inSpan);
  const focus = minutesIn(sessions, from, today);
  const open = tasks.filter((t) => !t.done);
  const ahead = open.filter((t) => t.due && t.due <= addDays(today, 13));

  const upcoming: Column[] = range(today, 14).map((d, i) => {
    const list = open.filter((t) => (i === 0 ? t.due && t.due <= d : t.due === d));
    return { key: d, label: i === 0 ? 'Today' : String(dayOfMonth(d)), full: i === 0 ? 'Today, with overdue' : fmt(d, { weekday: 'long', month: 'short', day: 'numeric' }), value: effortOf(list), detail: list.map((t) => t.item.title), now: i === 0 };
  });
  const past = days === 84 ? slots(today, 12, 7) : slots(today, days, 1);
  const name = (s: { from: string; to: string }) => (s.from === s.to ? fmt(s.to, { weekday: 'long', month: 'short', day: 'numeric' }) : `${short(s.from)} to ${short(s.to)}`);
  const column = (s: { from: string; to: string }, i: number, value: number, detail?: string[]): Column => ({ key: s.to, label: days === 84 ? short(s.from) : i === past.length - 1 ? 'Today' : String(dayOfMonth(s.to)), full: name(s), value, detail, now: i === past.length - 1 && days !== 84 });
  const finished = past.map((s, i) => { const l = done.filter((c) => within(c.day, s.from, s.to)); return column(s, i, l.length, l.map((c) => c.item.title)); });
  const focused = past.map((s, i) => column(s, i, minutesIn(sessions, s.from, s.to)));
  const bySubject = [...subjects.map((s) => ({ id: s.id as string | null, name: s.name, color: s.color as string | null })), { id: null, name: 'No subject', color: null }].map((s) => {
    const mine = (id: string | null) => (s.id === null ? !id || !subjects.some((x) => x.id === id) : id === s.id);
    return { ...s, open: open.filter((t) => mine(t.item.subjectId)).length, done: inSpan.filter((c) => mine(c.item.subjectId)).length, minutes: sessions.filter((f) => mine(f.subjectId) && within(sessionDay(f), from, today)).reduce((n, f) => n + f.minutes, 0) };
  }).filter((s) => s.open + s.done + s.minutes > 0).sort((a, b) => b.done + b.open - a.done - a.open);
  const most = Math.max(1, ...bySubject.map((s) => s.done));
  const num = (n: number) => String(Math.round(n));
  const tiny = (n: number) => (n < 60 ? `${Math.round(n)}m` : `${Math.round((n / 60) * 10) / 10}h`);

  if (!items.length && !sessions.length)
    return <div className="insights"><header className="app-head"><h1>Insights</h1></header><Empty icon={ChartNoAxesColumn} title="Nothing to show yet" action={<Button variant="primary" onClick={() => openApp('todo')}>Open To-Do</Button>}>Once you have tasks and focus sessions, you’ll see your workload and progress here.</Empty></div>;

  const panel = (title: string, sub: string, data: Column[], unit: [string, string], heading: string, format: (n: number) => string, long = format, wide = false) => (
    <section className={cx('panel', wide && 'wide')}><h2>{title}</h2><p>{sub}</p>{tables ? <DataTable data={data} unit={heading} format={long} /> : <Columns data={data} unit={unit} minutes={format === tiny} format={format} label={title} />}</section>
  );
  return (
    <div className="insights">
      <header className="app-head"><h1>Insights</h1>
        <Segmented label="Time range" value={span} onChange={setSpan} options={[{ value: '14', label: '2 weeks' }, { value: '28', label: '4 weeks' }, { value: '84', label: '12 weeks' }]} />
        <IconButton icon={tables ? ChartNoAxesColumn : Table2} label={tables ? 'Show charts' : 'Show as tables'} aria-pressed={tables} onClick={() => setTables(!tables)} /></header>
      <div className="insights-body">
        <dl className="tiles">
          <div><dt>Completed</dt><dd>{inSpan.length}</dd><Delta now={inSpan.length} before={earlier.length} format={num} /></div>
          <div><dt>Finished on time</dt><dd>{rate === null ? '–' : `${Math.round(rate * 100)}%`}</dd><dd className="note">{rate === null ? 'No deadlines in this period' : `Of ${inSpan.filter((c) => c.due).length} with a deadline`}</dd></div>
          <div><dt>Focus time</dt><dd>{focus ? fmtMinutes(focus) : '–'}</dd><Delta now={focus} before={minutesIn(sessions, addDays(from, -days), addDays(from, -1))} format={fmtMinutes} /></div>
          <div><dt>Due in the next 2 weeks</dt><dd>{ahead.length}</dd><dd className="note">{ahead.filter((t) => t.item.size === 'L').length} large</dd></div>
        </dl>
        <div className="panels">
          {panel('Workload ahead', 'The next 14 days. Small tasks count as 1, medium 2, large 4.', upcoming, ['point', 'points'], 'Points', num, num, true)}
          {panel('Tasks completed', days === 84 ? 'Per week' : 'Per day', finished, ['task', 'tasks'], 'Completed', num)}
          {panel('Focus time', days === 84 ? 'Per week' : 'Per day', focused, ['', ''], 'Focus time', tiny, (n) => (n ? fmtMinutes(n) : '–'))}
          <section className="panel wide"><h2>By subject</h2><p>Open work now, and what you finished in this period</p>
            <table className="subject-table"><thead><tr><th scope="col">Subject</th><th scope="col">Completed</th><th scope="col">Open</th><th scope="col">Focus time</th></tr></thead>
              <tbody>{bySubject.map((s) => <tr key={s.id ?? 'none'}><th scope="row"><span><Dot color={s.color} />{s.name}</span></th><td><span className="bar-cell"><i style={{ width: `${(s.done / most) * 100}%` }} /><b className="tabular">{s.done}</b></span></td><td className="tabular">{s.open}</td><td className="tabular">{s.minutes ? fmtMinutes(s.minutes) : '–'}</td></tr>)}</tbody></table>
          </section>
        </div>
      </div>
    </div>
  );
}
