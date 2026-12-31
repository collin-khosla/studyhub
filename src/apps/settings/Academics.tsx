import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { prefs, setPref } from '@/core/preferences';
import { PALETTE, TYPE } from '@/core/schema';
import { createSaved, renameTag, reorder, subjectUsage, tagCounts, touch, update } from '@/core/services/records';
import { commit, list, useCategories, useData, useSubjects, useTypes } from '@/core/store';
import type { Category, ItemType, Op, Subject } from '@/core/types';
import { removeRecords } from '@/features/itemActions';
import { Button, ColorPicker, confirm, Dialog, Dot, Empty, Field, IconButton, IconPicker, Input, SortableList, toast, TypeGlyph } from '@/ui';
import { Group, Switch } from './Row';

export type Editing = { kind: 'subject'; value?: Subject } | { kind: 'type'; value?: ItemType } | { kind: 'category'; value?: Category } | { kind: 'tag'; value: string };
const TITLE = { subject: 'subject', type: 'type', category: 'category', tag: 'tag' };

export function Editor({ e, close, saved }: { e: Editing; close: () => void; saved?: () => void }) {
  const initial = e.kind === 'tag' ? e.value : (e.value?.name ?? '');
  const [name, setName] = useState(initial);
  const [color, setColor] = useState(e.kind === 'subject' || e.kind === 'type' ? (e.value?.color ?? PALETTE[(e.kind === 'subject' ? list('subjects') : list('itemTypes')).length % PALETTE.length].hex) : '');
  const [teacher, setTeacher] = useState(e.kind === 'subject' ? (e.value?.teacher ?? '') : '');
  const [room, setRoom] = useState(e.kind === 'subject' ? (e.value?.room ?? '') : '');
  const [tracks, setTracks] = useState(e.kind === 'type' ? (e.value?.tracksCompletion ?? true) : true);
  const [icon, setIcon] = useState(e.kind === 'type' ? (e.value?.icon ?? 'calendar') : '');
  const table = e.kind === 'subject' ? 'subjects' : e.kind === 'type' ? 'itemTypes' : 'categories';
  const taken = e.kind !== 'tag' && list(table).some((r) => r.name.trim().toLowerCase() === name.trim().toLowerCase() && r.id !== e.value?.id);
  const save = async () => {
    const n = name.trim();
    if (!n || taken) return;
    const order = e.kind === 'tag' ? 0 : Math.max(-1, ...list(table).map((r) => r.order)) + 1;
    const write = (): Promise<unknown> => {
      if (e.kind === 'tag') return Promise.resolve(renameTag(e.value, n));
      if (e.kind === 'subject') { const v = { name: n, color, teacher: teacher.trim(), room: room.trim() }; return e.value ? update('subjects', e.value.id, v) : createSaved('subjects', { ...v, order }); }
      if (e.kind === 'type') return e.value ? update('itemTypes', e.value.id, { name: n, color, icon, ...(!e.value.builtIn && { tracksCompletion: tracks }) }) : createSaved('itemTypes', { name: n, color, icon, tracksCompletion: tracks, order });
      return e.value ? update('categories', e.value.id, { name: n }) : createSaved('categories', { name: n, order });
    };
    // Null means it wasn't saved, and the form keeps what was typed.
    if (await write().then((r) => r !== null, () => false)) { saved?.(); close(); }
  };
  return (
    <form onSubmit={(ev) => { ev.preventDefault(); void save(); }}>
      <div className="dialog-body stack">
        <Field label="Name" error={taken ? `You already have a ${TITLE[e.kind]} with this name.` : null} hint={e.kind === 'tag' ? 'If this tag already exists, the two are merged.' : undefined}>{(id, d) => <Input id={id} aria-describedby={d} aria-invalid={taken} autoFocus value={name} maxLength={60} onChange={(ev) => setName(ev.target.value)} />}</Field>
        {(e.kind === 'subject' || e.kind === 'type') && <div className="field"><span className="field-label">Color</span><ColorPicker label="Color" value={color} onChange={setColor} /></div>}
        {e.kind === 'type' && <div className="field"><span className="field-label">Icon</span><IconPicker label="Icon" value={icon} color={color} onChange={setIcon} /></div>}
        {e.kind === 'subject' && <div className="form-grid"><Field label="Teacher">{(id) => <Input id={id} value={teacher} placeholder="Optional" maxLength={120} onChange={(ev) => setTeacher(ev.target.value)} />}</Field><Field label="Room">{(id) => <Input id={id} value={room} placeholder="Optional" maxLength={80} onChange={(ev) => setRoom(ev.target.value)} />}</Field></div>}
        {e.kind === 'type' && !e.value?.builtIn && <Switch label="Can be completed" hint="Shows up in To-Do with a checkbox. Turn off for events that simply happen." checked={tracks} onChange={setTracks} />}
      </div>
      <footer className="dialog-foot"><Button variant="ghost" onClick={close}>Cancel</Button><Button variant="primary" type="submit" disabled={!name.trim() || taken}>Save</Button></footer>
    </form>
  );
}

export function Academics() {
  const subjects = useSubjects(), types = useTypes(), categories = useCategories();
  const items = useData((s) => s.items), notes = useData((s) => s.notes), resources = useData((s) => s.resources);
  const tags = useMemo(() => tagCounts({ items, notes, resources }), [items, notes, resources]);
  const [editing, setEditing] = useState<Editing | null>(null);
  const uses = (n: number) => (n === 1 ? '1 item' : `${n} items`);
  const tools = (name: string, edit: () => void, remove?: () => void) => <><IconButton small icon={Pencil} label={`Edit ${name}`} onClick={edit} />{remove && <IconButton small icon={Trash2} label={`Delete ${name}`} onClick={remove} />}</>;

  const dropSubject = async (s: Subject) => {
    const n = subjectUsage(s.id);
    if (n && !(await confirm({ title: `Delete ${s.name}?`, body: `${uses(n)} will stay, but won’t have a subject anymore.`, action: 'Delete subject', danger: true }))) return;
    removeRecords([{ table: 'subjects', id: s.id }], s.name);
  };
  const dropType = async (t: ItemType) => {
    const used = list('items').filter((i) => i.typeId === t.id);
    const to = t.tracksCompletion ? TYPE.task : TYPE.event;
    if (used.length && !(await confirm({ title: `Delete ${t.name}?`, body: `${uses(used.length)} of this type will become ${t.tracksCompletion ? 'tasks' : 'events'}.`, action: 'Delete type', danger: true }))) return;
    if (!(await commit(used.map((i): Op => ({ op: 'put', table: 'items', value: touch('items', i, { typeId: to }) }))).then(() => true, () => false))) return;
    if (prefs().calendar.defaultType === t.id) setPref('calendar', { defaultType: TYPE.assignment });
    removeRecords([{ table: 'itemTypes', id: t.id }], t.name);
  };
  return (
    <>
      <Group title="Subjects" about="Rename or recolor a subject here and it changes in every app.">
        <SortableList items={subjects} idOf={(s) => s.id} nameOf={(s) => s.name} onReorder={(n) => void reorder('subjects', n.map((s) => s.id))}>
          {(s) => <><Dot color={s.color} /><span className="truncate">{s.name}{(s.teacher || s.room) && <span className="muted"> · {[s.teacher, s.room].filter(Boolean).join(', ')}</span>}</span><span className="grow" />{tools(s.name, () => setEditing({ kind: 'subject', value: s }), () => void dropSubject(s))}</>}
        </SortableList>
        <Button size="sm" icon={Plus} className="set-add" onClick={() => setEditing({ kind: 'subject' })}>Add subject</Button>
      </Group>
      <Group title="Calendar and task types" about="Built-in types, Appointment among them, can be renamed and given another color or icon. Types you add can be deleted.">
        <SortableList items={types} idOf={(t) => t.id} nameOf={(t) => t.name} onReorder={(n) => void reorder('itemTypes', n.map((t) => t.id))}>
          {(t) => <><TypeGlyph type={t} size={17} /><span className="truncate">{t.name}</span><span className="chip">{t.tracksCompletion ? 'In To-Do' : 'Calendar only'}</span><span className="grow" />{tools(t.name, () => setEditing({ kind: 'type', value: t }), t.builtIn ? undefined : () => void dropType(t))}</>}
        </SortableList>
        <Button size="sm" icon={Plus} className="set-add" onClick={() => setEditing({ kind: 'type' })}>Add type</Button>
      </Group>
      <Group title="Categories" about="For sorting notes and files by what they are.">
        <SortableList items={categories} idOf={(c) => c.id} nameOf={(c) => c.name} onReorder={(n) => void reorder('categories', n.map((c) => c.id))}>
          {(c) => <><span className="truncate">{c.name}</span><span className="grow" />{tools(c.name, () => setEditing({ kind: 'category', value: c }), () => removeRecords([{ table: 'categories', id: c.id }], c.name))}</>}
        </SortableList>
        <Button size="sm" icon={Plus} className="set-add" onClick={() => setEditing({ kind: 'category' })}>Add category</Button>
      </Group>
      <Group title="Tags" about="Tags are created as you use them.">
        {tags.length ? tags.map((t) => <div key={t.tag} className="sort-row"><div className="main"><span className="truncate">#{t.tag}</span><span className="muted small">{uses(t.count)}</span></div>{tools(t.tag, () => setEditing({ kind: 'tag', value: t.tag }), async () => { if (await confirm({ title: `Remove #${t.tag}?`, body: `It will be taken off ${uses(t.count)}. The items themselves stay.`, action: 'Remove tag', danger: true })) { void renameTag(t.tag, null); toast(`Removed #${t.tag}`); } })}</div>) : <Empty title="No tags yet">Add one to any task, note or file.</Empty>}
      </Group>
      <Dialog open={!!editing} onClose={() => setEditing(null)} width={460} title={editing ? `${editing.value ? 'Edit' : 'New'} ${TITLE[editing.kind]}` : ''}>{editing && <Editor e={editing} close={() => setEditing(null)} />}</Dialog>
    </>
  );
}
