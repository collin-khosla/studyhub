import { Bell, BellOff, CalendarClock, CalendarDays, CheckSquare, Copy, DoorOpen, ExternalLink, Link2, MapPin, NotebookPen, Paperclip, Pencil, Repeat, Timer, Trash2 } from 'lucide-react';
import { addDays, diffDays, fmt, fmtTime } from '@/core/dates';
import { usePrefs } from '@/core/preferences';
import { openExternal } from '@/core/services/files';
import { bucketOf, clockOf, rank, SIZE_LABEL } from '@/core/services/priority';
import { build, update } from '@/core/services/records';
import { describeRepeat } from '@/core/services/recurrence';
import { fmtReminder } from '@/core/services/reminders';
import { clashes } from '@/core/services/schedule';
import { focusOn, isIdle, useTimer } from '@/core/state/focusTimer';
import { useNow } from '@/core/state/now';
import { commit, useData, useItems, useNotes, useRecord } from '@/core/store';
import type { ID, ISODate, Item } from '@/core/types';
import { editItem, openApp, openNote, openTask, reschedule, showOnCalendar } from '@/shell/shellStore';
import { Button, Checkbox, cx, MenuButton, SizeGlyph, SubjectChip, toast, tone, TypeGlyph } from '@/ui';
import { MoreHorizontal } from 'lucide-react';
import { AttachmentList } from './Attachments';
import { ClashNote } from './ItemEditor';
import { deleteItem, isScheduled, newNote, toggleDone } from './itemActions';
import { pickRecord } from './picker';

export const whenText = (item: Item, occurrence: ISODate | null, mode: '12' | '24', task: boolean) => {
  if (!item.end) return 'No deadline';
  const span = item.start ? diffDays(item.start, item.end) : 0;
  const end = occurrence ? addDays(occurrence, span) : item.end;
  const start = item.start ? addDays(end, -span) : null;
  const day = (d: ISODate) => fmt(d, { weekday: 'short', month: 'short', day: 'numeric' });
  const t = (x: string | null) => (x ? ` at ${fmtTime(x, mode)}` : '');
  if (task && !item.startTime) return `${start && start !== end ? `${day(start)} to ` : 'Due '}${day(end)}${t(item.endTime)}`;
  if (span === 0) return `${day(end)}${item.startTime ? `, ${fmtTime(item.startTime, mode)}${item.endTime ? ` to ${fmtTime(item.endTime, mode)}` : ''}` : ''}`;
  return `${day(start!)}${t(item.startTime)} to ${day(end)}${t(item.endTime)}`;
};

/** Shows the arithmetic behind a rank, so the order never feels arbitrary. */
export function RankBreakdown({ item, due, start }: { item: Item; due: ISODate | null; start: ISODate | null }) {
  const now = useNow();
  const weighting = usePrefs((p) => p.todo.weighting);
  const r = rank({ size: item.size, priority: item.priority, start, due, dueTime: clockOf(item), createdAt: item.createdAt }, now, weighting);
  const label = { high: 'High priority', medium: 'Medium priority', low: 'Low priority' }[r.level];
  return (
    <section className="rank-box" aria-label="Priority">
      <header><strong>{label}</strong><span className="num muted">{r.score} of 100</span></header>
      <div className="rank-bar" aria-hidden><i className="deadline" style={{ width: `${r.deadlinePoints}%` }} /><i className="workload" style={{ width: `${r.workloadPoints}%` }} /></div>
      <ul className="rank-key"><li><i className="deadline" />Deadline <b className="num">{r.deadlinePoints}</b></li><li><i className="workload" />Workload <b className="num">{r.workloadPoints}</b></li></ul>
      <p>{r.explanation}</p>
    </section>
  );
}

/** The same panel opens from Calendar and To-Do because both show the same record. */
export function ItemDetails({ id, occurrence, from, onClose }: { id: ID; occurrence: ISODate | null; from: 'calendar' | 'todo'; onClose?: () => void }) {
  const item = useRecord('items', id);
  const type = useRecord('itemTypes', item?.typeId);
  const subject = useRecord('subjects', item?.subjectId);
  const mode = usePrefs((p) => p.calendar.timeFormat);
  const now = useNow();
  const allNotes = useNotes();
  const timerItem = useTimer((s) => s.itemId);
  const resources = useData((s) => s.resources);
  const items = useItems(), types = useData((s) => s.itemTypes);
  if (!item) return null;
  const task = type?.tracksCompletion ?? true;
  const notes = allNotes.filter((n) => n.itemIds.includes(id));
  const done = item.repeat ? !!occurrence && occurrence in item.done : item.completedAt !== null;
  const span = item.start && item.end ? diffDays(item.start, item.end) : 0;
  const due = occurrence ? addDays(occurrence, span) : item.end;
  const start = item.start && (occurrence ?? item.start);
  const late = task && !done && bucketOf(due, clockOf(item), now) === 'overdue';
  const go = (fn: () => void) => () => { onClose?.(); fn(); };
  const scheduled = isScheduled(item.typeId);
  const timed = scheduled && !!item.startTime && !done;
  const found = timed ? clashes(items, types, { ...item, start: start ?? due, end: due }, id) : [];

  return (
    <article className="details tone" style={tone(subject?.color ?? type?.color)}>
      <header>
        {task && <Checkbox checked={done} onChange={(v) => toggleDone(item, v, occurrence)} label={done ? 'Reopen' : 'Mark complete'} />}
        <div>
          <h2 className={cx(done && 'struck')}>{item.title}</h2>
          <div className="chips"><span className="chip"><TypeGlyph type={type ?? undefined} size={13} />{type?.name ?? 'Item'}</span><SubjectChip id={item.subjectId} />{late && <span className="chip alert">Overdue</span>}</div>
        </div>
      </header>
      <ul className="facts">
        <li><CalendarDays size={16} aria-hidden /><span>{whenText(item, occurrence, mode, task)}</span></li>
        {item.location && <li><MapPin size={16} aria-hidden /><span><span className="sr-only">Location: </span>{item.location}</span></li>}
        {item.repeat && <li><Repeat size={16} aria-hidden /><span>{describeRepeat(item.repeat)}{item.repeat.until ? ` until ${fmt(item.repeat.until, { month: 'short', day: 'numeric' })}` : ''}</span></li>}
        {timed && item.reminder !== 'default' && <li>{item.reminder === 'off' ? <BellOff size={16} aria-hidden /> : <Bell size={16} aria-hidden />}<span>{item.reminder === 'off' ? 'No reminder' : `Reminder ${fmtReminder(item.reminder).toLowerCase()}`}</span></li>}
        {task && item.size && <li><span className="fact-icon"><SizeGlyph size={item.size} /></span><span>{SIZE_LABEL[item.size]} task</span></li>}
        {subject && (subject.room || subject.teacher) && <li><DoorOpen size={16} aria-hidden /><span>{subject.name}: {[subject.room, subject.teacher].filter(Boolean).join(', ')}</span></li>}
      </ul>
      <ClashNote found={found} />
      {task && !done && from === 'todo' && <RankBreakdown item={item} due={due} start={start} />}
      {item.description && <p className="prose">{item.description}</p>}
      {!!item.steps.length && (
        <section><h3>Steps <span className="muted num">{item.steps.filter((s) => s.done).length}/{item.steps.length}</span></h3>
          <ul className="step-list">{item.steps.map((s) => (
            <li key={s.id}><Checkbox small checked={s.done} label={s.text} onChange={(v) => void update('items', id, { steps: item.steps.map((x) => (x.id === s.id ? { ...x, done: v } : x)) })} /><span className={cx(s.done && 'struck')}>{s.text}</span></li>
          ))}</ul>
        </section>
      )}
      {!!item.links.length && (
        <section><h3>Links</h3><ul className="plain-list">{item.links.map((l) => (
          <li key={l.id}><button type="button" className="text-link" onClick={() => openExternal(l.url)}><Link2 size={15} aria-hidden /><span className="truncate">{l.label || l.url.replace(/^https?:\/\/(www\.)?/, '')}</span><ExternalLink size={13} aria-hidden /></button></li>
        ))}</ul></section>
      )}
      {item.resourceIds.some((r) => resources[r]?.deletedAt === null) && <section><h3>Attachments</h3><AttachmentList ids={item.resourceIds} /></section>}
      {item.notes && <section><h3>Notes to self</h3><p className="prose">{item.notes}</p></section>}
      {!!notes.length && (
        <section><h3>Linked notes</h3><ul className="plain-list">{notes.map((n) => <li key={n.id}><button type="button" className="text-link" onClick={go(() => openNote(n.id))}><NotebookPen size={15} aria-hidden /><span className="truncate">{n.title || 'Untitled note'}</span></button></li>)}</ul></section>
      )}
      <footer>
        <Button size="sm" icon={Pencil} onClick={go(() => editItem({ id, occurrence: item.repeat ? occurrence : null }))}>Edit</Button>
        {scheduled && !done && !!due && <Button size="sm" variant="ghost" icon={CalendarClock} onClick={go(() => reschedule({ id, occurrence: item.repeat ? occurrence : null }))}>Reschedule</Button>}
        {from === 'calendar' && task && !done && <Button size="sm" variant="ghost" icon={CheckSquare} onClick={go(() => openTask(item.repeat ? `${id}@${occurrence}` : id))}>To-Do</Button>}
        {from === 'todo' && due && <Button size="sm" variant="ghost" icon={CalendarDays} onClick={go(() => showOnCalendar(due))}>Calendar</Button>}
        {task && !done && <Button size="sm" variant="ghost" icon={Timer} onClick={go(() => { if (isIdle(useTimer.getState()) || timerItem !== id) focusOn(id, item.subjectId); openApp('focus'); })}>Focus</Button>}
        <MenuButton small icon={MoreHorizontal} label="More actions" items={[
          { label: 'New note about this', icon: NotebookPen, onSelect: go(() => newNote({ title: item.title, subjectId: item.subjectId, itemIds: [id] })) },
          { label: 'Link a note…', icon: Link2, onSelect: async () => { const n = await pickRecord('notes', notes.map((x) => x.id)); const note = n && allNotes.find((x) => x.id === n); if (note) void update('notes', note.id, { itemIds: [...note.itemIds, id] }); } },
          { label: 'Attach a file…', icon: Paperclip, onSelect: async () => { const r = await pickRecord('resources', item.resourceIds); if (r) void update('items', id, { resourceIds: [...item.resourceIds, r] }); } },
          { label: 'Duplicate', icon: Copy, onSelect: () => {
            const { id: _i, createdAt: _c, updatedAt: _u, deletedAt: _d, rev: _r, sample: _s, ...rest } = item;
            const copy = build('items', { ...rest, title: `${item.title} (copy)`, completedAt: null, done: {}, skips: [], start, end: due });
            void commit([{ op: 'put', table: 'items', value: copy }]).then(() => toast(`Duplicated “${item.title}”`, { action: { label: 'Edit the copy', run: () => { onClose?.(); editItem({ id: copy.id }); } } }), () => {});
          } },
          'separator',
          { label: 'Delete', icon: Trash2, danger: true, onSelect: async () => { if (await deleteItem(item, item.repeat ? occurrence : null)) onClose?.(); } },
        ]} />
      </footer>
    </article>
  );
}
