import { ArrowRight, Flag, MapPin, Pause, Play } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { addDays, dayOfMonth, fmt, fmtAgo, fmtRelative, fmtTime, range, startOfWeek, toMinutes } from '@/core/dates';
import { usePrefs, type WidgetId } from '@/core/preferences';
import { buildTasks, compareTasks, type TaskView } from '@/core/services/priority';
import { expand, type Occurrence } from '@/core/services/recurrence';
import { fmtMinutes, minutesIn, recentActivity, weekProgress } from '@/core/services/stats';
import { clock, pause, PHASE_LABEL, remaining, start, useTimer } from '@/core/state/focusTimer';
import { useNow } from '@/core/state/now';
import { useData, useItems, useNotes, useResources, useSessions, useSubjectMap } from '@/core/store';
import { toggleDone } from '@/features/itemActions';
import { layoutRow } from '@/apps/calendar/layout';
import { useColor } from '@/apps/calendar/model';
import { openApp, openNote, openResource, openTask, showItem } from '@/shell/shellStore';
import { useTicking } from '@/shell/TopBar';
import { Checkbox, cx, Digits, Dot, IconButton, tone, TypeGlyph } from '@/ui';

export const WIDGETS: Record<WidgetId, { name: string; about: string; wide?: boolean }> = {
  today: { name: 'Today', about: 'What’s due now, with overdue work first' },
  progress: { name: 'This week', about: 'How much of the week’s work is done' },
  fortnight: { name: 'Next two weeks', about: 'Every deadline on one line of time', wide: true },
  next: { name: 'Next event', about: 'The next events, exams and appointments' },
  focus: { name: 'Focus timer', about: 'Start a session without opening the app' },
  recent: { name: 'Recent activity', about: 'Jump back into what you touched last' },
  notes: { name: 'Pinned notes', about: 'Pinned first, then recently edited' },
};

export function useHomeData() {
  const items = useItems();
  const types = useData((s) => s.itemTypes);
  const now = useNow();
  const weighting = usePrefs((p) => p.todo.weighting);
  const weekStart = usePrefs((p) => p.calendar.weekStart);
  return useMemo(() => {
    const tasks = buildTasks(items, types, now, weighting).sort(compareTasks('smart'));
    const open = tasks.filter((t) => !t.done);
    const events = expand(items.filter((i) => types[i.typeId] && (!types[i.typeId].tracksCompletion || types[i.typeId].expires)), now.today, addDays(now.today, 14))
      .filter((o) => !o.done && (o.start > now.today || (o.end >= now.today && (!o.item.startTime || (o.start === now.today && (o.item.endTime ?? o.item.startTime) > now.time)))))
      .sort((a, b) => a.start.localeCompare(b.start) || (a.item.startTime ?? '').localeCompare(b.item.startTime ?? ''));
    const from = startOfWeek(now.today, weekStart);
    return { now, tasks, open, overdue: open.filter((t) => t.bucket === 'overdue'), dueToday: open.filter((t) => t.bucket === 'today'), events, week: weekProgress(tasks, from, addDays(from, 6)) };
  }, [items, types, now, weighting, weekStart]);
}
type HomeData = ReturnType<typeof useHomeData>;

export const eventWhen = (o: Occurrence, now: HomeData['now'], mode: '12' | '24') => {
  const t = o.item.startTime;
  if (o.start <= now.today) {
    if (!t) return 'Today, all day';
    const m = toMinutes(t) - toMinutes(now.time);
    return m <= 0 ? 'Happening now' : m < 60 ? `In ${m} min` : `Today at ${fmtTime(t, mode)}`;
  }
  return `${fmtRelative(o.start, now.today)}${t ? ` at ${fmtTime(t, mode)}` : ''}`;
};

/** A narrow widget with no neighbour takes the full row, so the grid never has a hole. */
export function rows(ids: WidgetId[]): { id: WidgetId; full: boolean }[] {
  const out: { id: WidgetId; full: boolean }[] = [];
  let open = -1;
  for (const id of ids) {
    const full = !!WIDGETS[id].wide;
    if (full && open >= 0) { out[open].full = true; open = -1; } else if (!full) open = open >= 0 ? -1 : out.length;
    out.push({ id, full });
  }
  if (open >= 0) out[open].full = true;
  return out;
}

const Card = ({ id, title, action, children }: { id: WidgetId; title?: ReactNode; action?: { label: string; run: () => void }; children: ReactNode }) => (
  <section className="widget" aria-label={WIDGETS[id].name}>
    <header><h2>{title ?? WIDGETS[id].name}</h2>{action && <button type="button" className="link-btn" onClick={action.run}>{action.label}</button>}</header>
    {children}
  </section>
);

function Today({ d }: { d: HomeData }) {
  const color = useColor();
  const list = [...d.overdue, ...d.dueToday];
  const row = (t: TaskView) => (
    <li key={t.key} className="tone" style={tone(color(t.item))}><Checkbox checked={false} label={`Complete ${t.item.title}`} onChange={() => toggleDone(t.item, true, t.occurrence)} /><button type="button" onClick={() => openTask(t.key)}><span className="truncate">{t.item.title}</span></button>{t.bucket === 'overdue' && <span className="chip alert">Overdue</span>}</li>
  );
  const next = d.open.find((t) => t.due && t.bucket !== 'overdue' && t.bucket !== 'today');
  return (
    <Card id="today" title={<>Today {list.length > 0 && <span className="muted">{list.length}</span>}</>} action={list.length > 4 ? { label: 'See all', run: () => openApp('todo') } : undefined}>
      {list.length ? <ul className="w-list">{list.slice(0, 4).map(row)}</ul> : <p className="w-empty">{next ? <>Nothing due today. Next up is <button type="button" className="link-btn" onClick={() => openTask(next.key)}>{next.item.title}</button>, due {fmtRelative(next.due!, d.now.today)}.</> : 'Nothing due today.'}</p>}
    </Card>
  );
}
function Progress({ d }: { d: HomeData }) {
  const { done, total } = d.week;
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <Card id="progress">
      {total ? <><p className="w-big">{done}<small> of {total} done</small></p><div className="meter" role="progressbar" aria-label="Week progress" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%` }} /></div><p className="w-note">{done === total ? 'Everything for this week is finished.' : `${total - done} left before the week ends.`}</p></> : <p className="w-empty">No deadlines this week.</p>}
    </Card>
  );
}
/** The signature view: two weeks as one strip, each assignment a bar that runs to its flag. */
function Fortnight({ d }: { d: HomeData }) {
  const color = useColor();
  const { today } = d.now;
  const days = range(today, 14);
  const occs = d.open.filter((t) => t.due && t.due >= today && t.due <= days[13] && !(t.item.repeat && t.item.size === 'S')).map((t): Occurrence => ({ key: t.key, item: t.item, date: t.occurrence ?? t.due!, start: t.start && t.start < t.due! ? t.start : t.due!, end: t.due!, done: false }));
  const segs = layoutRow(occs, today, 14).filter((s) => s.lane < 5);
  return (
    <Card id="fortnight" action={{ label: 'Open Calendar', run: () => openApp('calendar') }}>
      <div className="fort">
        {days.map((x, i) => <span key={x} className={cx('fort-day', i === 0 && 'today', [0, 6].includes(new Date(`${x}T12:00`).getDay()) && 'weekend')} style={{ gridColumn: i + 1 }}><small>{fmt(x, { weekday: 'narrow' })}</small><b>{dayOfMonth(x)}</b></span>)}
        {segs.map((s) => (
          <button key={s.occ.key} type="button" className={cx('fort-bar tone', !s.startsHere && 'open-start', s.span === 1 && 'single')} style={{ ...tone(color(s.occ.item)), gridColumn: `${s.col + 1} / span ${s.span}`, gridRow: s.lane + 2 }} aria-label={`${s.occ.item.title}, due ${fmt(s.occ.end, { weekday: 'long', month: 'long', day: 'numeric' })}`} title={`${s.occ.item.title}, due ${fmtRelative(s.occ.end, today)}`} onClick={() => openTask(s.occ.key)}>
            {s.span > 1 && <span className="truncate">{s.occ.item.title}</span>}<i><Flag size={10} fill="currentColor" aria-hidden /></i>
          </button>
        ))}
        {!segs.length && <p className="w-empty fort-empty">No deadlines in the next two weeks.</p>}
      </div>
    </Card>
  );
}
function Next({ d }: { d: HomeData }) {
  const color = useColor();
  const mode = usePrefs((p) => p.calendar.timeFormat);
  const subjects = useSubjectMap();
  const types = useData((s) => s.itemTypes);
  const [first, ...then] = d.events.slice(0, 3);
  const place = first?.item.location || subjects[first?.item.subjectId ?? '']?.room;
  return (
    <Card id="next">
      {first ? <><button type="button" className="w-event tone" style={tone(color(first.item))} onClick={() => showItem(first.item.id, first.date)}><strong><TypeGlyph type={types[first.item.typeId]} size={16} plain />{first.item.title}</strong><span>{eventWhen(first, d.now, mode)}</span>{place && <span className="w-place"><MapPin size={13} aria-hidden /><span className="truncate">{place}</span></span>}</button>
        {!!then.length && <ul className="w-list w-then">{then.map((o) => <li key={o.key} className="tone" style={tone(color(o.item))}><button type="button" onClick={() => showItem(o.item.id, o.date)}><TypeGlyph type={types[o.item.typeId]} plain /><span className="truncate">{o.item.title}</span></button><small>{eventWhen(o, d.now, mode)}</small></li>)}</ul>}</> : <p className="w-empty">No events in the next two weeks.</p>}
    </Card>
  );
}
function Focus({ d }: { d: HomeData }) {
  const t = useTimer();
  useTicking(t.running);
  const sessions = useSessions();
  const min = minutesIn(sessions, d.now.today, d.now.today);
  return (
    <Card id="focus" action={{ label: 'Open', run: () => openApp('focus') }}>
      <div className={cx('w-focus', t.running && 'on')}><p className="w-big"><Digits>{clock(remaining(t))}</Digits></p><IconButton icon={t.running ? Pause : Play} fill label={t.running ? 'Pause timer' : `Start ${PHASE_LABEL[t.phase].toLowerCase()}`} onClick={t.running ? pause : start} /></div>
      <p className="w-note">{min ? `${fmtMinutes(min)} focused today` : PHASE_LABEL[t.phase]}</p>
    </Card>
  );
}
function Recent() {
  const items = useItems(), notes = useNotes(), resources = useResources(), sessions = useSessions();
  const types = useData((s) => s.itemTypes);
  const { time } = useNow();
  const list = useMemo(() => recentActivity({ items, notes, resources, sessions, types }, 4), [items, notes, resources, sessions, types, time]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = { items: openTask, notes: openNote, resources: openResource, sessions: () => openApp('focus') };
  return (
    <Card id="recent">{list.length ? <ul className="w-list">{list.map((a) => <li key={a.key}><button type="button" onClick={() => open[a.table](a.id)}><span className="truncate"><span className="muted">{a.verb}</span> {a.title}</span></button><small>{fmtAgo(a.at)}</small></li>)}</ul> : <p className="w-empty">What you add and edit will show up here.</p>}</Card>
  );
}
function Notes() {
  const notes = useNotes();
  const subjects = useSubjectMap();
  const list = [...notes].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt).slice(0, 4);
  return <Card id="notes">{list.length ? <ul className="w-list">{list.map((n) => <li key={n.id}><button type="button" onClick={() => openNote(n.id)}><Dot color={subjects[n.subjectId ?? '']?.color} /><span className="truncate">{n.title || 'Untitled note'}</span></button><ArrowRight size={14} aria-hidden /></li>)}</ul> : <p className="w-empty">No notes yet.</p>}</Card>;
}
export const Widget = ({ id, d }: { id: WidgetId; d: HomeData }) => {
  if (id === 'today') return <Today d={d} />;
  if (id === 'progress') return <Progress d={d} />;
  if (id === 'fortnight') return <Fortnight d={d} />;
  if (id === 'next') return <Next d={d} />;
  if (id === 'focus') return <Focus d={d} />;
  if (id === 'recent') return <Recent />;
  return <Notes />;
};
