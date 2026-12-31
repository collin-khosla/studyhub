import { CalendarX2, Link2, ListChecks, MapPin, Paperclip, Plus, StickyNote, Tag, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent, type RefObject } from 'react';
import { addDays, diffDays, fmtTime, weekday } from '@/core/dates';
import { newId } from '@/core/id';
import { prefs, usePrefs } from '@/core/preferences';
import { MAX_LOCATION, safeUrl, TYPE } from '@/core/schema';
import { createSaved } from '@/core/services/records';
import type { Occurrence } from '@/core/services/recurrence';
import { fmtReminder, REMINDERS } from '@/core/services/reminders';
import { clashes, endAfter, fmtLength, lengthOf, LENGTHS } from '@/core/services/schedule';
import { useNow } from '@/core/state/now';
import { get, useData, useItems } from '@/core/store';
import type { ISODate, Item, LinkRef, Recurrence, Reminder, Step, TimeHM } from '@/core/types';
import { editItem, showOnCalendar, useShell, type EditorTarget } from '@/shell/shellStore';
import { Button, Checkbox, confirm, cx, DateField, Dialog, Field, IconButton, Input, Segmented, Select, SizePicker, SubjectSelect, TagInput, Textarea, TimeField, toast, TypeSelect } from '@/ui';
import { AttachmentList } from './Attachments';
import { deleteItem, isScheduled, isTaskType, saveItem } from './itemActions';
import { pickRecord } from './picker';

type Draft = Pick<Item, 'typeId' | 'title' | 'description' | 'notes' | 'subjectId' | 'start' | 'end' | 'startTime' | 'endTime' | 'location' | 'reminder' | 'size' | 'priority' | 'steps' | 'links' | 'resourceIds' | 'tags' | 'repeat'>;

const initial = ({ id, occurrence, draft }: EditorTarget): Draft => {
  const base: Draft = {
    typeId: prefs().calendar.defaultType, title: '', description: '', notes: '', subjectId: null, start: null, end: null, startTime: null, endTime: null, location: '', reminder: 'default',
    size: prefs().todo.defaultSize, priority: 'auto', steps: [], links: [], resourceIds: [], tags: [], repeat: null,
  };
  const item = get('items', id);
  if (!item) return { ...base, ...draft };
  const d = { ...base, ...Object.fromEntries(Object.keys(base).map((k) => [k, item[k as keyof Item]])) } as Draft;
  if (item.repeat && occurrence) {
    const span = item.start && item.end ? diffDays(item.start, item.end) : 0;
    d.start = item.start && occurrence;
    d.end = addDays(occurrence, span);
  }
  return d;
};

const REPEATS = [
  { value: 'daily', label: 'Every day' }, { value: 'weekdays', label: 'Every weekday' }, { value: 'weekly', label: 'Every week' },
  { value: 'biweekly', label: 'Every 2 weeks' }, { value: 'monthly', label: 'Every month' }, { value: 'yearly', label: 'Every year' }, { value: 'custom', label: 'Custom' },
] as const;
type RepeatKey = (typeof REPEATS)[number]['value'];
const keyOf = (r: Recurrence | null): RepeatKey | null => {
  if (!r) return null;
  const days = [...r.weekdays].sort().join();
  if (r.freq === 'weekly' && r.interval === 1 && days === '1,2,3,4,5') return 'weekdays';
  if (r.freq === 'weekly' && r.weekdays.length <= 1 && r.interval <= 2) return r.interval === 1 ? 'weekly' : 'biweekly';
  if (r.interval === 1 && r.freq !== 'weekly') return r.freq;
  return 'custom';
};
const ruleFor = (k: RepeatKey | null, anchor: ISODate, until: ISODate | null): Recurrence | null => {
  if (!k) return null;
  const rule = (freq: Recurrence['freq'], interval = 1, weekdays: number[] = []) => ({ freq, interval, weekdays, until });
  if (k === 'weekdays') return rule('weekly', 1, [1, 2, 3, 4, 5]);
  if (k === 'weekly' || k === 'biweekly') return rule('weekly', k === 'weekly' ? 1 : 2, [weekday(anchor)]);
  if (k === 'custom') return rule('weekly', 1, [...new Set([weekday(anchor), (weekday(anchor) + 2) % 7])]);
  return rule(k);
};
const DAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAY_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function RepeatField({ rule, anchor, onChange }: { rule: Recurrence | null; anchor: ISODate | null; onChange: (r: Recurrence | null) => void }) {
  const key = keyOf(rule);
  const [custom, setCustom] = useState(key === 'custom');
  if (!anchor) return null;
  return (
    <>
      <Field label="Repeat">{(id) => <Select id={id} value={custom && rule ? 'custom' : key} none="Doesn’t repeat" options={[...REPEATS]} onChange={(k) => { setCustom(k === 'custom'); onChange(ruleFor(k, anchor, rule?.until ?? null)); }} />}</Field>
      {rule && <Field label="Repeat until">{(id) => <DateField id={id} value={rule.until} placeholder="No end date" onChange={(until) => onChange({ ...rule, until })} />}</Field>}
      {rule && custom && (
        <div className="repeat-custom">
          <span>Every</span>
          <Input type="number" min={1} max={99} aria-label="Repeat interval" value={rule.interval} onChange={(e) => onChange({ ...rule, interval: Math.max(1, Math.min(99, Number(e.target.value) || 1)) })} />
          <Select label="Repeat unit" value={rule.freq} onChange={(f) => f && onChange({ ...rule, freq: f, weekdays: f === 'weekly' ? [weekday(anchor)] : [] })}
            options={[{ value: 'daily', label: 'days' }, { value: 'weekly', label: 'weeks' }, { value: 'monthly', label: 'months' }, { value: 'yearly', label: 'years' }]} />
          {rule.freq === 'weekly' && (
            <div className="day-picks" role="group" aria-label="Repeat on">
              {DAYS.map((d, i) => {
                const on = rule.weekdays.includes(i);
                return <button key={i} type="button" aria-pressed={on} aria-label={DAY_FULL[i]} onClick={() => onChange({ ...rule, weekdays: on && rule.weekdays.length > 1 ? rule.weekdays.filter((x) => x !== i) : [...new Set([...rule.weekdays, i])] })}>{d}</button>;
              })}
            </div>
          )}
        </div>
      )}
    </>
  );
}

/** How long something lasts. A length that isn't on the list, because the end time was typed, is shown as it is. */
export function LengthField({ value, onChange, label = 'Length' }: { value: number | null; onChange: (minutes: number | null) => void; label?: string }) {
  const list = value && !LENGTHS.includes(value) ? [...LENGTHS, value].sort((a, b) => a - b) : LENGTHS;
  return <Field label={label}>{(id) => <Select id={id} value={value ? String(value) : null} none="No end time" options={list.map((m) => ({ value: String(m), label: fmtLength(m) }))} onChange={(v) => onChange(v ? Number(v) : null)} />}</Field>;
}

export function ReminderField({ value, onChange }: { value: Reminder; onChange: (r: Reminder) => void }) {
  const { lead, system } = usePrefs((p) => p.notifications);
  const list = typeof value === 'number' && !REMINDERS.includes(value) ? [...REMINDERS, value].sort((a, b) => a - b) : REMINDERS;
  return (
    <Field label="Reminder" hint={value === 'off' || system ? undefined : 'Shows in the bell. For an alert outside this tab, turn on notifications in Settings.'}>{(id, d) => (
      <div aria-describedby={d}><Select id={id} value={String(value)} onChange={(v) => v && onChange(v === 'default' || v === 'off' ? v : Number(v))}
        options={[{ value: 'default', label: `Usual (${fmtReminder(lead).toLowerCase()})` }, { value: 'off', label: 'No reminder' }, ...list.map((m) => ({ value: String(m), label: fmtReminder(m) }))]} /></div>
    )}</Field>
  );
}

/** Says what else is on at that time. Only a note, because overlapping is sometimes the plan. */
export function ClashNote({ found }: { found: Occurrence[] }) {
  const mode = usePrefs((p) => p.calendar.timeFormat);
  if (!found.length) return null;
  const [{ item }] = found;
  return <p className="clash"><CalendarX2 size={16} aria-hidden /><span>Overlaps with “{item.title}” at {fmtTime(item.startTime!, mode)}{found.length > 1 && ` and ${found.length - 1} more`}.</span></p>;
}

function StepsField({ steps, onChange }: { steps: Step[]; onChange: (s: Step[]) => void }) {
  const [text, setText] = useState('');
  const add = () => { if (text.trim()) onChange([...steps, { id: newId(), text: text.trim(), done: false }]); setText(''); };
  return (
    <div className="field"><span className="field-label">Steps</span>
      <ul className="step-edit">
        {steps.map((s) => (
          <li key={s.id}>
            <Checkbox small checked={s.done} label={`Mark ${s.text} done`} onChange={(done) => onChange(steps.map((x) => (x.id === s.id ? { ...x, done } : x)))} />
            <input value={s.text} aria-label="Step" onChange={(e) => onChange(steps.map((x) => (x.id === s.id ? { ...x, text: e.target.value } : x)))} onBlur={() => !s.text.trim() && onChange(steps.filter((x) => x.id !== s.id))} />
            <IconButton small icon={X} label="Remove step" onClick={() => onChange(steps.filter((x) => x.id !== s.id))} />
          </li>
        ))}
        <li><Plus size={16} aria-hidden /><input value={text} placeholder="Add a step" aria-label="Add a step" onChange={(e) => setText(e.target.value)} onBlur={add} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} /></li>
      </ul>
    </div>
  );
}

export function LinksField({ links, onChange }: { links: LinkRef[]; onChange: (l: LinkRef[]) => void }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState<string | null>(null);
  const add = () => {
    if (!url.trim()) return setError(null);
    const safe = safeUrl(url);
    if (!safe) return setError('That isn’t a web address. Try something like example.com/page.');
    onChange([...links, { id: newId(), url: safe, label: '' }]);
    setUrl('');
    setError(null);
  };
  return (
    <Field label="Links" error={error}>{(id, d) => (
      <>
        {links.map((l) => (
          <div key={l.id} className="link-row"><Link2 size={15} aria-hidden /><span className="truncate">{l.label || l.url.replace(/^https?:\/\/(www\.)?/, '')}</span><IconButton small icon={X} label="Remove link" onClick={() => onChange(links.filter((x) => x.id !== l.id))} /></div>
        ))}
        <Input id={id} aria-describedby={d} aria-invalid={!!error} value={url} placeholder="Paste a web address and press Enter" onChange={(e) => setUrl(e.target.value)} onBlur={add} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
      </>
    )}</Field>
  );
}

function Form({ target, close, cancel, onType, dirty }: { target: EditorTarget; close: () => void; cancel: () => void; onType: (id: string) => void; dirty: RefObject<boolean> }) {
  const [start] = useState(() => initial(target));
  const [d, setD] = useState(start);
  const [saving, setSaving] = useState(false);
  useEffect(() => { onType(d.typeId); }, [d.typeId, onType]);
  useEffect(() => { dirty.current = JSON.stringify(d) !== JSON.stringify(start); return () => { dirty.current = false; }; }, [d, start, dirty]);
  const [tried, setTried] = useState(false);
  const { today } = useNow();
  const item = get('items', target.id);
  const task = isTaskType(d.typeId);
  // Events and exams happen at a time. Everything else is due by one.
  const scheduled = isScheduled(d.typeId);
  const patch = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const [extras, setExtras] = useState<Set<string>>(() => new Set([d.steps.length && 'steps', d.links.length && 'links', d.resourceIds.length && 'files', d.tags.length && 'tags', d.notes && 'notes'].filter(Boolean) as string[]));
  const reveal = (k: string) => setExtras((s) => new Set(s).add(k));

  const titleError = tried && !d.title.trim() ? 'Give it a title so you can find it later.' : null;
  const dateError = d.start && d.end && d.start > d.end
    ? (scheduled ? 'It ends before it starts.' : 'The assigned date is after the due date.')
    : scheduled && tried && !d.end ? 'Choose a date.' : null;
  const timeError = scheduled && d.startTime && d.endTime && (d.start ?? d.end) === d.end && d.endTime <= d.startTime ? 'The end time is before the start time. If it runs past midnight, set Ends to the next day.' : null;
  const length = scheduled ? lengthOf(d) : null;
  const items = useItems(), types = useData((s) => s.itemTypes);
  const { start: from, end: to, startTime, endTime } = d;
  const found = useMemo(() => (scheduled && !timeError ? clashes(items, types, { start: from, end: to, startTime, endTime }, target.id) : []), [scheduled, timeError, items, types, from, to, startTime, endTime, target.id]);

  const setType = (typeId: string) => {
    const next = isScheduled(typeId);
    // A task's clock time is when it is due; an event's is when it starts.
    const size = d.size ?? prefs().todo.defaultSize;
    const day = d.start ?? d.end;
    if (typeId === TYPE.appointment && day && !d.endTime && d.startTime) return patch({ typeId, size, ...endAfter(day, d.startTime, prefs().calendar.appointmentLength) });
    if (!next && scheduled) patch({ typeId, size, startTime: null, endTime: d.startTime ?? d.endTime });
    else if (next && !scheduled) patch({ typeId, size, startTime: d.endTime, endTime: null, end: d.end ?? today, start: d.end ?? today });
    else patch({ typeId, size });
  };
  const setStart = (start: ISODate | null) => {
    if (!scheduled || !start) return patch({ start });
    const from = d.start ?? d.end;
    patch({ start, end: from && d.end ? addDays(start, Math.max(0, diffDays(from, d.end))) : start });
  };
  /** Moving the start moves the end with it, so the length stays what it was. */
  const setStartTime = (t: TimeHM | null) => {
    const day = d.start ?? d.end;
    if (!t || !day) return patch({ startTime: t, ...(!t && { endTime: null }) });
    const keep = length ?? (d.typeId === TYPE.appointment && !d.endTime ? prefs().calendar.appointmentLength : null);
    patch({ startTime: t, ...(keep && { start: day, ...endAfter(day, t, keep) }) });
  };
  const setLength = (minutes: number | null) => {
    const day = d.start ?? d.end;
    if (!day || !d.startTime) return;
    patch(minutes ? { start: day, ...endAfter(day, d.startTime, minutes) } : { endTime: null, end: day });
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (saving || !d.title.trim() || dateError || timeError || (scheduled && !d.end)) return;
    const clean: Partial<Item> = { ...d, title: d.title.trim(), size: task ? d.size : null, ...(d.repeat === null && item?.repeat && { completedAt: null }) };
    // The form stays open, with everything in it, unless the change really was saved.
    setSaving(true);
    if (item) { if (await saveItem(item, clean, target.occurrence ?? null)) close(); setSaving(false); return; }
    const made = await createSaved('items', clean);
    setSaving(false);
    if (!made) return;
    close();
    const type = get('itemTypes', made.typeId)?.name ?? 'Item';
    toast(`${type} added`, made.end ? { action: { label: 'Show', run: () => showOnCalendar(made.end) } } : {});
  };

  return (
    <form onSubmit={submit} noValidate className="item-form">
      <div className="dialog-body">
        <Field label="Title" error={titleError} className="title-field">{(id, desc) => <Input id={id} aria-describedby={desc} aria-invalid={!!titleError} autoFocus value={d.title} placeholder={task ? 'What needs doing?' : 'What’s happening?'} maxLength={500} onChange={(e) => patch({ title: e.target.value })} />}</Field>
        <div className="form-grid">
          <Field label="Type">{(id) => <TypeSelect id={id} value={d.typeId} onChange={setType} />}</Field>
          <Field label="Subject">{(id) => <SubjectSelect id={id} value={d.subjectId} onChange={(subjectId) => patch({ subjectId })} />}</Field>
          {!scheduled ? (
            <>
              <Field label="Assigned">{(id) => <DateField id={id} label="Assigned" value={d.start} placeholder="Optional" onChange={setStart} />}</Field>
              <div className="pair">
                <Field label="Due" error={dateError}>{(id) => <DateField id={id} label="Due" value={d.end} placeholder="No deadline" onChange={(end) => patch({ end, ...(!end && { start: null, endTime: null, repeat: null }) })} />}</Field>
                <Field label="Due time">{(id) => <TimeField id={id} value={d.endTime} onChange={(endTime) => patch({ endTime, ...(endTime && !d.end && { end: today }) })} />}</Field>
              </div>
            </>
          ) : (
            <>
              <div className="pair">
                <Field label="Starts" error={d.end ? null : dateError}>{(id) => <DateField id={id} label="Starts" clearable={false} value={d.start ?? d.end} onChange={setStart} />}</Field>
                <Field label="From">{(id) => <TimeField id={id} value={d.startTime} placeholder="All day" onChange={setStartTime} />}</Field>
              </div>
              <div className="pair">
                <Field label="Ends" error={d.end ? dateError : null}>{(id) => <DateField id={id} label="Ends" clearable={false} value={d.end} onChange={(end) => patch({ end, start: d.start ?? d.end ?? end })} />}</Field>
                <Field label="Until" error={timeError}>{(id) => <TimeField id={id} value={d.endTime} placeholder="–" onChange={(endTime) => patch({ endTime })} />}</Field>
              </div>
            </>
          )}
          {task && (
            <>
              <div className="field"><span className="field-label">Size</span><SizePicker fill value={d.size ?? 'M'} onChange={(size) => patch({ size })} /></div>
              <div className="field"><span className="field-label">Priority</span><Segmented fill label="Priority" value={d.priority} onChange={(priority) => patch({ priority })} options={[{ value: 'auto', label: 'Auto' }, { value: 'high', label: 'High' }, { value: 'medium', label: 'Medium' }, { value: 'low', label: 'Low' }]} /></div>
            </>
          )}
          {scheduled && d.startTime && (<><LengthField value={length} onChange={setLength} /><ReminderField value={d.reminder} onChange={(reminder) => patch({ reminder })} /></>)}
          <RepeatField rule={d.repeat} anchor={d.start ?? d.end} onChange={(repeat) => patch({ repeat })} />
        </div>
        <div role="status"><ClashNote found={found} /></div>
        {/* Exams happen somewhere too. A task keeps the field only if it already has a place. */}
        {(scheduled || d.location) && <Field label="Location">{(id) => <div className="with-icon"><MapPin size={16} aria-hidden /><Input id={id} value={d.location} maxLength={MAX_LOCATION} placeholder="Add a location, venue, building, or room..." onChange={(e) => patch({ location: e.target.value })} />{d.location && <IconButton small icon={X} label="Remove location" onClick={() => patch({ location: '' })} />}</div>}</Field>}
        <Field label="Description">{(id) => <Textarea id={id} rows={3} value={d.description} placeholder={scheduled ? 'What to bring, who to ask for, how to get there…' : 'Instructions, page numbers, rubric…'} onChange={(e) => patch({ description: e.target.value })} />}</Field>
        {extras.has('steps') && <StepsField steps={d.steps} onChange={(steps) => patch({ steps })} />}
        {extras.has('links') && <LinksField links={d.links} onChange={(links) => patch({ links })} />}
        {extras.has('files') && (
          <div className="field"><span className="field-label">Attachments</span>
            <AttachmentList ids={d.resourceIds} onRemove={(id) => patch({ resourceIds: d.resourceIds.filter((x) => x !== id) })} />
            <Button size="sm" icon={Paperclip} onClick={async () => { const id = await pickRecord('resources', d.resourceIds); if (id) setD((x) => ({ ...x, resourceIds: [...x.resourceIds, id] })); }}>Attach a file</Button>
          </div>
        )}
        {extras.has('tags') && <Field label="Tags">{(id) => <TagInput id={id} value={d.tags} onChange={(tags) => patch({ tags })} />}</Field>}
        {extras.has('notes') && <Field label="Notes to self">{(id) => <Textarea id={id} rows={3} value={d.notes} onChange={(e) => patch({ notes: e.target.value })} />}</Field>}
        <div className="form-extras">
          {([['steps', 'Steps', ListChecks], ['links', 'Link', Link2], ['files', 'Attachment', Paperclip], ['tags', 'Tags', Tag], ['notes', 'Notes to self', StickyNote]] as const)
            .filter(([k]) => !extras.has(k) && (k !== 'steps' || task)).map(([k, l, I]) => <Button key={k} size="sm" variant="ghost" icon={I} onClick={() => reveal(k)}>{l}</Button>)}
        </div>
      </div>
      <footer className="dialog-foot">
        {item && <Button variant="ghost" icon={Trash2} className="grow" onClick={async () => { if (await deleteItem(item, target.occurrence)) close(); }}>Delete</Button>}
        <Button variant="ghost" onClick={cancel}>Cancel</Button>
        <Button variant="primary" type="submit" aria-disabled={saving}>{item ? 'Save changes' : `Add ${(get('itemTypes', d.typeId)?.name ?? 'item').toLowerCase()}`}</Button>
      </footer>
    </form>
  );
}

export function ItemEditorHost() {
  const target = useShell((s) => s.editor);
  const [shown, setShown] = useState(target);
  if (target && target !== shown) setShown(target);
  const [typeId, setType] = useState('');
  const dirty = useRef(false);
  const close = () => editItem(null);
  const cancel = async () => {
    if (!dirty.current || (await confirm({ title: 'Discard what you’ve entered?', body: 'It hasn’t been saved yet.', action: 'Discard', cancel: 'Keep editing', danger: true }))) close();
  };
  const name = (get('itemTypes', typeId)?.name ?? 'item').toLowerCase();
  return (
    <Dialog open={!!target} onClose={() => void cancel()} width={660} className={cx('item-editor')} title={`${shown?.id ? 'Edit' : 'New'} ${name}`}>
      {shown && <Form key={shown.id ?? 'new'} target={shown} close={close} cancel={() => void cancel()} onType={setType} dirty={dirty} />}
    </Dialog>
  );
}
