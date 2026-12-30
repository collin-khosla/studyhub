import { ArrowDownWideNarrow, CalendarClock, CalendarDays, ChevronDown, Flag, Gauge, Layers, ListChecks, MoreHorizontal, PartyPopper, Pencil, Repeat, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { addDays, dayOfMonth, fmt, fmtShort, fmtTime, range, toISO } from '@/core/dates';
import { setPref, usePrefs } from '@/core/preferences';
import { buildTasks, compareTasks, EFFORT, SIZE_LABEL, type TaskSort, type TaskView } from '@/core/services/priority';
import { useNow } from '@/core/state/now';
import { setSession, useSession } from '@/core/state/session';
import { useData, useItems, useRecord, useSubjectMap, useSubjects, useTypes } from '@/core/store';
import type { ISODate, Item, PriorityOverride, Size } from '@/core/types';
import { ItemDetails } from '@/features/ItemDetails';
import { deleteItem, moveItem, toggleDone } from '@/features/itemActions';
import { QuickAdd } from '@/features/QuickAdd';
import { fold } from '@/core/services/search';
import { update } from '@/core/services/records';
import { editItem, showOnCalendar } from '@/shell/shellStore';
import { Button, Checkbox, cx, Dialog, Empty, IconButton, Menu, MenuButton, Popover, SearchField, SizeGlyph, SubjectChip, toast, tone, type MenuEntry } from '@/ui';
import { useSize } from '../calendar/model';
import './todo.css';

const BUCKETS = [['overdue', 'Overdue'], ['today', 'Today'], ['upcoming', 'Upcoming'], ['later', 'Later'], ['nodate', 'No deadline']] as const;
const HINT: Record<string, string> = { upcoming: 'Next 7 days', later: 'More than a week away' };
const SORTS: Record<TaskSort, string> = { smart: 'Smart priority', due: 'Due date', size: 'Size', title: 'Title', created: 'Newest first' };
const GROUPS = { time: 'When it’s due', subject: 'Subject', type: 'Type', none: 'No groups' } as const;
const PAGE = 50;
/** As many blocks as fit in a column of the workload strip. */
const BLOCKS = 9;
const LEVEL = { high: 'High', medium: 'Medium', low: 'Low' } as const;

/** The week as blocks: each block is a task, and taller blocks are bigger tasks. */
function LoadStrip({ tasks, today, selected, onSelect }: { tasks: TaskView[]; today: ISODate; selected: string | null; onSelect: (k: string) => void }) {
  const subjects = useSubjectMap(), types = useData((s) => s.itemTypes);
  const overdue = tasks.filter((t) => t.bucket === 'overdue');
  const cols: { key: string; label: string; sub: string; list: TaskView[] }[] = range(today, 7).map((d) => ({ key: d, label: d === today ? 'Today' : fmt(d, { weekday: 'short' }), sub: String(dayOfMonth(d)), list: tasks.filter((t) => t.due === d && t.bucket !== 'overdue') }));
  if (overdue.length) cols.unshift({ key: 'late', label: 'Overdue', sub: '', list: overdue });
  const max = Math.max(8, ...cols.map((c) => c.list.reduce((n, t) => n + EFFORT[t.item.size ?? 'M'], 0)));
  const effort = (t: TaskView) => EFFORT[t.item.size ?? 'M'];
  return (
    <section className="load" aria-label="Workload for the next 7 days" style={{ gridTemplateColumns: `repeat(${cols.length}, minmax(0, 1fr))` }}>
      {cols.map((c) => (
        <div key={c.key} className={cx('load-col', c.key === today && 'today', c.key === 'late' && 'late')}>
          <div className="load-stack">
            {[...c.list].sort((a, b) => effort(b) - effort(a)).slice(0, c.list.length > BLOCKS ? BLOCKS - 1 : BLOCKS).reverse().map((t) => (
              <button key={t.key} type="button" className={cx('load-block tone', t.item.size ?? 'M', selected === t.key && 'on')} title={t.item.title} aria-label={`${t.item.title}, ${SIZE_LABEL[t.item.size ?? 'M']}`}
                style={{ ...tone((subjects[t.item.subjectId ?? ''] ?? types[t.item.typeId])?.color), height: `${(EFFORT[t.item.size ?? 'M'] / max) * 100}%` }} onClick={() => onSelect(t.key)}>{t.item.size !== 'S' && <span>{t.item.title}</span>}</button>
            ))}
            {c.list.length > BLOCKS && <small className="load-more">+{c.list.length - BLOCKS + 1}<span className="sr-only"> more</span></small>}
          </div>
          <span>{c.label} <b>{c.sub}</b></span>
        </div>
      ))}
    </section>
  );
}

const rowMenu = (t: TaskView, today: ISODate): MenuEntry[] => {
  const { item, occurrence } = t;
  // Something on a single day moves as a whole. A working period keeps its start and only gets a new end.
  const startFor = (end: ISODate) => (!item.start ? null : item.start === item.end || (t.start && t.start > end) ? end : t.start);
  const due = (label: string, end: ISODate | null): MenuEntry => ({ label, onSelect: () => void (end ? moveItem(item, occurrence, { end, start: startFor(end) }) : update('items', item.id, { start: null, end: null })), checked: t.due === end });
  return [
    { label: 'Edit', icon: Pencil, onSelect: () => editItem({ id: item.id, occurrence }) },
    { label: 'Due date', icon: CalendarClock, sub: [due('Today', today), due('Tomorrow', addDays(today, 1)), due('In a week', addDays(today, 7)), !item.repeat && due('No deadline', null)] },
    { label: 'Size', icon: Gauge, sub: (['S', 'M', 'L'] as Size[]).map((s) => ({ label: SIZE_LABEL[s], node: <SizeGlyph size={s} />, checked: item.size === s, onSelect: () => void update('items', item.id, { size: s }) })) },
    { label: 'Priority', icon: Flag, sub: (['auto', 'high', 'medium', 'low'] as PriorityOverride[]).map((p) => ({ label: p === 'auto' ? 'Automatic' : LEVEL[p], checked: item.priority === p, onSelect: () => void update('items', item.id, { priority: p }) })) },
    !!t.due && { label: 'Show in Calendar', icon: CalendarDays, onSelect: () => showOnCalendar(t.due) },
    'separator',
    { label: 'Delete', icon: Trash2, danger: true, onSelect: () => void deleteItem(item, occurrence) },
  ];
};

function TaskRow({ t, selected, onSelect, today }: { t: TaskView; selected: boolean; onSelect: () => void; today: ISODate }) {
  const mode = usePrefs((p) => p.calendar.timeFormat);
  const subject = useRecord('subjects', t.item.subjectId);
  const type = useData((s) => s.itemTypes[t.item.typeId]);
  const [leaving, setLeaving] = useState(false);
  const { item } = t;
  const steps = item.steps.length ? `${item.steps.filter((s) => s.done).length}/${item.steps.length}` : null;
  // The tick lands first, then the row leaves, so completing something feels acknowledged.
  const complete = (v: boolean) => {
    if (!v) return toggleDone(item, false, t.occurrence);
    setLeaving(true);
    setTimeout(() => { toggleDone(item, true, t.occurrence); setLeaving(false); }, document.documentElement.dataset.motion === 'reduced' ? 0 : 320);
  };
  return (
    <li className={cx('task tone', selected && 'selected', leaving && 'leaving', t.done && 'done')} style={tone(subject?.color ?? type?.color)}>
      <Checkbox checked={t.done || leaving} onChange={complete} label={`${t.done ? 'Reopen' : 'Complete'} ${item.title}`} />
      <button type="button" className="task-main" onClick={onSelect} aria-expanded={selected}>
        <span className="task-title"><strong>{item.title}</strong>{item.repeat && <Repeat size={13} aria-label="Repeats" />}</span>
        <span className="task-meta">
          {t.done ? <span className="muted">Completed {fmtShort(toISO(new Date(t.doneAt!)))}</span> : t.reasons.map((r) => <span key={r.text} className={cx('chip', r.tone)}>{r.text}</span>)}
          <SubjectChip id={item.subjectId} />
          {steps && <span className="chip"><ListChecks size={12} aria-hidden />{steps}</span>}
        </span>
      </button>
      <span className="task-due num">{t.due ? <>{fmt(t.due, { month: 'short', day: 'numeric' })}{t.dueTime && <small>{fmtTime(t.dueTime, mode)}</small>}</> : <span className="muted">–</span>}</span>
      <span className="task-size" title={`${SIZE_LABEL[item.size ?? 'M']} task`}><SizeGlyph size={item.size ?? 'M'} /><span className="sr-only">{SIZE_LABEL[item.size ?? 'M']}</span></span>
      {!t.done && <span className={cx('level', t.level)} title={t.explanation}><span className="sr-only">Priority: </span>{LEVEL[t.level]}</span>}
      <MenuButton small icon={MoreHorizontal} label={`Options for ${item.title}`} items={rowMenu(t, today)} />
    </li>
  );
}

function Filters() {
  const { subjects, types, sizes } = useSession((s) => s.todo);
  const allSubjects = useSubjects();
  const allTypes = useTypes().filter((t) => t.tracksCompletion);
  const n = subjects.length + types.length + sizes.length;
  const flip = (key: 'subjects' | 'types' | 'sizes', list: string[], v: string) => setSession('todo', { [key]: list.includes(v) ? list.filter((x) => x !== v) : [...list, v] });
  const pill = (key: 'subjects' | 'types' | 'sizes', list: string[], v: string, label: string, color?: string) => (
    <button key={v} type="button" aria-pressed={list.includes(v)} className="pill tone" style={tone(color)} onClick={() => flip(key, list, v)}>{label}</button>
  );
  return (
    <Popover align="end" className="todo-filters" label="Filter tasks" trigger={<Button icon={SlidersHorizontal} aria-label={n ? `Filter, ${n} active` : 'Filter'}>Filter{n > 0 && <span className="count">{n}</span>}</Button>}>
      <h3>Subject</h3><div>{allSubjects.map((s) => pill('subjects', subjects, s.id, s.name, s.color))}{pill('subjects', subjects, 'none', 'No subject')}</div>
      <h3>Type</h3><div>{allTypes.map((t) => pill('types', types, t.id, t.name, t.color))}</div>
      <h3>Size</h3><div>{(['S', 'M', 'L'] as Size[]).map((s) => pill('sizes', sizes, s, SIZE_LABEL[s]))}</div>
      {n > 0 && <Button size="sm" variant="ghost" onClick={() => setSession('todo', { subjects: [], types: [], sizes: [] })}>Clear filters</Button>}
    </Popover>
  );
}

const summary = (tasks: TaskView[]) => {
  const n = (b: string) => tasks.filter((t) => t.bucket === b).length;
  const large = tasks.filter((t) => t.item.size === 'L' && t.daysLeft !== null && t.daysLeft <= 7).length;
  const parts = [n('overdue') && `${n('overdue')} overdue`, n('today') && `${n('today')} due today`, n('upcoming') && `${n('upcoming')} in the next week`, large && `${large} large`].filter(Boolean);
  return parts.length ? parts.join(', ') : tasks.length ? 'Nothing due in the next week' : 'Nothing open';
};

export default function TodoApp() {
  const items = useItems();
  const types = useData((s) => s.itemTypes), subjects = useSubjectMap();
  const now = useNow();
  const { sort, group, weighting, showDone } = usePrefs((p) => p.todo);
  const session = useSession((s) => s.todo);
  const [query, setQuery] = useState('');
  const [closed, setClosed] = useState<string[]>([]);
  const [host, size] = useSize<HTMLDivElement>();
  const wide = size.width >= 860;

  const all = useMemo(() => buildTasks(items, types, now, weighting), [items, types, now, weighting]);
  const shown = useMemo(() => {
    const words = fold(query).split(/\s+/).filter(Boolean);
    const subjectOf = (i: Item) => (i.subjectId && subjects[i.subjectId] ? i.subjectId : 'none');
    return all.filter(({ item: i }) => {
      const text = words.length ? fold(`${i.title} ${i.description} ${i.location} ${subjects[i.subjectId ?? '']?.name ?? ''} ${types[i.typeId]?.name ?? ''} ${i.tags.join(' ')}`) : '';
      return words.every((w) => text.includes(w)) && (!session.subjects.length || session.subjects.includes(subjectOf(i))) && (!session.types.length || session.types.includes(i.typeId)) && (!session.sizes.length || session.sizes.includes(i.size ?? 'M'));
    }).sort(compareTasks(sort));
  }, [all, query, session, sort, subjects, types]);

  const open = shown.filter((t) => !t.done);
  const done = shown.filter((t) => t.done).sort((a, b) => b.doneAt! - a.doneAt!);
  const groups: [string, string, TaskView[]][] = group === 'time' ? BUCKETS.map(([k, l]) => [k, l, open.filter((t) => t.bucket === k)])
    : group === 'none' ? [['all', sort === 'smart' ? 'In priority order' : 'All tasks', open]]
    : group === 'subject' ? [...Object.values(subjects).sort((a, b) => a.order - b.order).map((s) => [s.id, s.name, open.filter((t) => t.item.subjectId === s.id)] as [string, string, TaskView[]]), ['none', 'No subject', open.filter((t) => !t.item.subjectId || !subjects[t.item.subjectId])]]
    : Object.values(types).sort((a, b) => a.order - b.order).map((t) => [t.id, t.name, open.filter((x) => x.item.typeId === t.id)]);

  const current = all.find((t) => t.key === session.selected);
  const select = (key: string | null) => setSession('todo', { selected: key === session.selected ? null : key });
  /** Long groups open a page at a time, so thousands of tasks don't slow every click down. */
  const [pages, setPages] = useState<Record<string, number>>({});
  const listOf = (key: string, list: TaskView[]) => {
    const upTo = Math.max((pages[key] ?? 1) * PAGE, list.findIndex((t) => t.key === session.selected) + 1);
    const left = list.length - upTo;
    return <><ul>{list.slice(0, upTo).map(row)}</ul>{left > 0 && <Button variant="ghost" size="sm" className="more" onClick={() => setPages({ ...pages, [key]: Math.ceil(upTo / PAGE) + 1 })}>Show {Math.min(PAGE, left)} more of {left}</Button>}</>;
  };
  const row = (t: TaskView) => <TaskRow key={t.key} t={t} today={now.today} selected={t.key === session.selected} onSelect={() => select(t.key)} />;
  const details = current && <ItemDetails key={current.key} id={current.item.id} occurrence={current.occurrence} from="todo" onClose={() => !wide && select(null)} />;
  const filtered = !!(query || session.subjects.length || session.types.length || session.sizes.length);
  const openAll = all.filter((t) => !t.done);
  const checked = (value: string, cur: string, label: string, set: () => void): MenuEntry => ({ label, checked: value === cur, onSelect: set });

  return (
    <div className={cx('todo', wide && current && 'with-details')} ref={host}>
      <div className="todo-main">
        <header className="app-head">
          <div className="todo-title"><h1>To-Do</h1><p className="muted">{summary(openAll)}</p></div>
          <SearchField label="Search tasks" value={query} onChange={setQuery} />
          <Filters />
          <Menu items={[{ heading: 'Sort by' }, ...(Object.keys(SORTS) as TaskSort[]).map((s) => checked(s, sort, SORTS[s], () => setPref('todo', { sort: s }))), 'separator', { heading: 'Group by' }, ...(Object.keys(GROUPS) as (keyof typeof GROUPS)[]).map((g) => checked(g, group, GROUPS[g], () => setPref('todo', { group: g })))]}>
            <Button icon={ArrowDownWideNarrow} aria-label={`Sort and group. Sorted by ${SORTS[sort]}`}><span className="sort-label">{SORTS[sort]}</span></Button>
          </Menu>
        </header>
        <div className="todo-scroll">
          {openAll.length > 0 && !filtered && <LoadStrip tasks={openAll} today={now.today} selected={session.selected} onSelect={select} />}
          <QuickAdd subjectId={session.subjects.length === 1 && session.subjects[0] !== 'none' ? session.subjects[0] : null} onAdded={(i) => toast(`Added “${i.title}”`)} />
          {groups.filter(([, , l]) => l.length).map(([key, label, list]) => {
            const shut = closed.includes(key);
            return (
              <section key={key} className={cx('task-group', key)}>
                <h2><button type="button" aria-expanded={!shut} onClick={() => setClosed(shut ? closed.filter((c) => c !== key) : [...closed, key])}><ChevronDown size={16} aria-hidden />{label} <span className="muted">{list.length}</span>{HINT[key] && <span className="hint">{HINT[key]}</span>}</button></h2>
                {!shut && listOf(key, list)}
              </section>
            );
          })}
          {!open.length && (filtered
            ? <Empty icon={Layers} title="No open tasks match" action={<Button onClick={() => { setQuery(''); setSession('todo', { subjects: [], types: [], sizes: [] }); }}>Clear search and filters</Button>}>Nothing fits what you’re looking for right now.</Empty>
            : <Empty icon={PartyPopper} title={done.length ? 'Everything is done' : 'Your list is empty'}>{done.length ? 'Enjoy the quiet, or add what’s coming next.' : 'Add a task above, or create an assignment in Calendar. It will show up here by itself.'}</Empty>)}
          {!!done.length && (
            <section className="task-group completed">
              <h2><button type="button" aria-expanded={showDone} onClick={() => setPref('todo', { showDone: !showDone })}><ChevronDown size={16} aria-hidden />Completed <span className="muted">{done.length}</span></button></h2>
              {showDone && listOf('done', done)}
            </section>
          )}
        </div>
      </div>
      {wide && current && <aside className="todo-details" aria-label="Task details"><IconButton small icon={X} label="Close details" className="close" onClick={() => select(null)} />{details}</aside>}
      {!wide && size.width > 0 && <Dialog open={!!current} onClose={() => select(null)} title={current?.item.title ?? 'Task'} hideTitle width={460}><div className="dialog-body todo-sheet">{details}</div></Dialog>}
    </div>
  );
}
