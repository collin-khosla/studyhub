import { addDays, addMonths, diffDays } from '../dates';
import { newId } from '../id';
import { normalizeTag, tidyItem, TYPE } from '../schema';
import { commit, get, list, useData } from '../store';
import { TABLES, type BaseRecord, type Folder, type ID, type ISODate, type Item, type Note, type Op, type TableName, type Tables } from '../types';
import { anchorOf } from './recurrence';

/** The write API every app shares. Nothing else constructs records or change sets. */
type Draft<K extends TableName> = Partial<Omit<Tables[K], keyof BaseRecord>>;

const blank: { [K in TableName]: Omit<Tables[K], keyof BaseRecord> } = {
  items: {
    typeId: TYPE.task, title: '', description: '', notes: '', subjectId: null, start: null, end: null, startTime: null, endTime: null, location: '', reminder: 'default',
    size: null, priority: 'auto', completedAt: null, steps: [], links: [], resourceIds: [], tags: [], repeat: null, skips: [], done: {},
  },
  itemTypes: { name: '', color: '#56645F', icon: 'check', tracksCompletion: true, expires: false, builtIn: false, order: 0 },
  subjects: { name: '', color: '#2F55D4', teacher: '', room: '', order: 0 },
  categories: { name: '', order: 0 },
  folders: { name: '', kind: 'folder', parentId: null, subjectId: null },
  resources: {
    kind: 'file', name: '', description: '', fileName: '', mime: '', size: 0, blobId: null, url: '', thumb: null, subjectId: null,
    folderId: null, categoryId: null, topic: '', tags: [], favorite: false,
  },
  notes: { title: '', content: null, text: '', subjectId: null, categoryId: null, topic: '', tags: [], pinned: false, favorite: false, itemIds: [], resourceIds: [] },
  revisions: { noteId: '', title: '', content: null, text: '' },
  sessions: { itemId: null, subjectId: null, startedAt: 0, minutes: 0, plannedMinutes: 0 },
};

const put = <K extends TableName>(table: K, value: Tables[K]) => ({ op: 'put', table, value }) as Op;
const raw = <K extends TableName>(table: K, id: ID) => useData.getState()[table][id] as Tables[K] | undefined;

export const build = <K extends TableName>(table: K, draft: Draft<K>, at = Date.now()): Tables[K] => {
  const record = { ...blank[table], ...draft, id: newId(), createdAt: at, updatedAt: at, deletedAt: null, rev: 1 } as unknown as Tables[K];
  return table === 'items' ? (tidyItem(record as Item) as Tables[K]) : record;
};
export const touch = <K extends TableName>(table: K, record: Tables[K], patch: Partial<Tables[K]>): Tables[K] => {
  const next = { ...record, ...patch, updatedAt: Date.now(), rev: record.rev + 1 };
  return table === 'items' ? (tidyItem(next as unknown as Item) as unknown as Tables[K]) : next;
};

export function create<K extends TableName>(table: K, draft: Draft<K>): Tables[K] {
  const record = build(table, draft);
  void commit([put(table, record)]);
  return record;
}
/** Like create, but waits for the disk. Null means it could not be saved, which the person has already been told. */
export async function createSaved<K extends TableName>(table: K, draft: Draft<K>): Promise<Tables[K] | null> {
  const record = build(table, draft);
  return commit([put(table, record)]).then(() => record, () => null);
}
export function update<K extends TableName>(table: K, id: ID, patch: Partial<Tables[K]>): Promise<void> {
  const record = raw(table, id);
  return record ? commit([put(table, touch(table, record, patch))]) : Promise.resolve();
}
export const reorder = <K extends 'subjects' | 'categories' | 'itemTypes'>(table: K, ids: ID[]) =>
  commit(ids.flatMap((id, order) => {
    const r = raw(table, id);
    return r && r.order !== order ? [put(table, touch(table, r, { order } as Partial<Tables[K]>))] : [];
  }));

/** Moves to Recently deleted. Links from other records stay in place so a restore reconnects everything. */
export function trash(targets: { table: TableName; id: ID }[]): Promise<void> {
  const at = Date.now();
  return commit(targets.flatMap(({ table, id }) => {
    const r = raw(table, id);
    return r && r.deletedAt === null ? [put(table, touch(table, r, { deletedAt: at } as Partial<Tables[typeof table]>))] : [];
  }));
}
/** Bringing back a folder brings back what was deleted along with it, but nothing deleted separately. */
const withContents = (targets: { table: TableName; id: ID }[]) => {
  const { folders, resources } = useData.getState();
  const all = new Map(targets.map((t) => [`${t.table}/${t.id}`, t]));
  for (const { id } of targets.filter((t) => t.table === 'folders')) {
    const at = folders[id]?.deletedAt;
    if (!at) continue;
    const inside = descendants(Object.values(folders).filter((f) => f.deletedAt === at), id);
    for (const f of inside) all.set(`folders/${f}`, { table: 'folders', id: f });
    for (const r of Object.values(resources)) if (r.deletedAt === at && r.folderId && inside.includes(r.folderId)) all.set(`resources/${r.id}`, { table: 'resources', id: r.id });
  }
  return [...all.values()];
};
export const restore = (targets: { table: TableName; id: ID }[]): Promise<void> =>
  commit(withContents(targets).flatMap(({ table, id }) => {
    const r = raw(table, id);
    return r ? [put(table, touch(table, r, { deletedAt: null } as Partial<Tables[typeof table]>))] : [];
  }));

const purgeOps = (table: TableName, r: Tables[TableName]): Op[] => {
  const ops: Op[] = [{ op: 'purge', table, id: r.id }];
  if (table === 'resources' && (r as Tables['resources']).blobId) ops.push({ op: 'purgeBlob', id: (r as Tables['resources']).blobId! });
  if (table === 'notes')
    for (const rev of Object.values(useData.getState().revisions)) if (rev.noteId === r.id) ops.push({ op: 'purge', table: 'revisions', id: rev.id });
  return ops;
};
export const deletedRecords = (state: ReturnType<typeof useData.getState>) =>
  TABLES.flatMap((table) => (Object.values(state[table]) as Tables[TableName][]).filter((r) => r.deletedAt !== null).map((record) => ({ table, record })))
    .sort((a, b) => b.record.deletedAt! - a.record.deletedAt!);
/** Permanently removes trashed records, optionally only those older than a cutoff. */
export const emptyTrash = (before = Infinity) =>
  commit(deletedRecords(useData.getState()).filter((d) => d.record.deletedAt! < before).flatMap((d) => purgeOps(d.table, d.record)));
export const purge = (table: TableName, id: ID) => {
  const r = raw(table, id);
  return r ? commit(purgeOps(table, r)) : Promise.resolve();
};

/* ── Items ─────────────────────────────────────────────────────────────── */

/** Completing from any app lands here, which is why Calendar and To-Do can never disagree. */
export function setDone(id: ID, done: boolean, occurrence: ISODate | null = null) {
  const item = get('items', id);
  if (!item) return Promise.resolve();
  if (!item.repeat) return update('items', id, { completedAt: done ? Date.now() : null });
  const date = occurrence ?? anchorOf(item)!;
  const rest = Object.fromEntries(Object.entries(item.done).filter(([d]) => d !== date));
  return update('items', id, { done: done ? { ...rest, [date]: Date.now() } : rest });
}

/** Moves an item by whole days, keeping its length. */
export const shiftDates = (i: Pick<Item, 'start' | 'end'>, days: number) => ({
  start: i.start && addDays(i.start, days), end: i.end && addDays(i.end, days),
});

/** A copy of a series that begins at one of its occurrences. */
const copyFrom = (series: Item, date: ISODate, patch: Partial<Item>) => {
  const { id: _i, createdAt: _c, updatedAt: _u, deletedAt: _d, rev: _r, ...rest } = series;
  return build('items', { ...rest, ...shiftDates(series, diffDays(anchorOf(series)!, date)), completedAt: null, ...patch });
};
/** Notes linked to a series stay linked to the part that was split off. */
const relink = (from: ID, to: ID) => list('notes').filter((n) => n.itemIds.includes(from)).map((n) => put('notes', touch('notes', n, { itemIds: [...n.itemIds, to] })));

/** Splits one occurrence off a repeating item so it can differ from the series. */
export function detach(id: ID, date: ISODate, patch: Partial<Item>): { item: Item; saved: Promise<void> } | null {
  const series = get('items', id);
  if (!series?.repeat) return null;
  const single = copyFrom(series, date, { completedAt: series.done[date] ?? null, skips: [], done: {}, ...patch, repeat: null });
  return { item: single, saved: commit([put('items', touch('items', series, { skips: [...series.skips, date] })), put('items', single), ...relink(id, single.id)]) };
}
const upTo = (series: Item, date: ISODate): Partial<Item> => ({
  repeat: series.repeat && { ...series.repeat, until: addDays(date, -1) },
  skips: series.skips.filter((d) => d < date), done: Object.fromEntries(Object.entries(series.done).filter(([d]) => d < date)),
});
/** Ends a series just before one occurrence. Earlier ones, and what was completed, stay as they were. */
export const endBefore = (id: ID, date: ISODate) => {
  const series = get('items', id);
  return series?.repeat ? update('items', id, upTo(series, date)) : Promise.resolve();
};
/** Changes one occurrence and everything after it. What came before keeps its own dates and history. */
export function splitSeries(id: ID, date: ISODate, patch: Partial<Item>): { item: Item; saved: Promise<void> } | null {
  const series = get('items', id);
  if (!series?.repeat) return null;
  const later = copyFrom(series, date, {
    skips: series.skips.filter((d) => d >= date), done: Object.fromEntries(Object.entries(series.done).filter(([d]) => d >= date)),
  });
  const start = patch.start !== undefined ? patch.start : later.start;
  const end = patch.end ?? later.end;
  const next = touch('items', later, { ...patch, ...(end && seriesDates(later, date, start, end)), ...(patch.repeat !== undefined && { repeat: patch.repeat }) });
  const whole = next.repeat ? next : { ...next, skips: [], done: {}, completedAt: series.done[date] ?? null };
  return { item: whole, saved: commit([put('items', touch('items', series, upTo(series, date))), put('items', { ...whole, rev: 1 }), ...relink(id, whole.id)]) };
}
export const skipOccurrence = (id: ID, date: ISODate) => {
  const series = get('items', id);
  return series ? update('items', id, { skips: [...series.skips, date] }) : Promise.resolve();
};

/* ── Subjects, folders, tags ───────────────────────────────────────────── */

/** Records that point at a subject, so deleting one can say what it affects. */
export const subjectUsage = (id: ID) =>
  (['items', 'notes', 'resources', 'folders'] as const).reduce((n, t) => n + list(t).filter((r) => r.subjectId === id).length, 0);

export const folderPath = (folders: Readonly<Record<ID, Folder>>, id: ID | null): Folder[] => {
  const path: Folder[] = [];
  for (let f = id ? folders[id] : undefined; f && f.deletedAt === null && !path.includes(f); f = f.parentId ? folders[f.parentId] : undefined) path.unshift(f);
  return path;
};
export const descendants = (folders: Folder[], id: ID): ID[] => {
  const found = [id];
  for (const at of found) for (const f of folders) if (f.parentId === at && !found.includes(f.id)) found.push(f.id);
  return found;
};

/** Moves a folder's subject along with everything inside it. Refuses to move a folder into itself. */
export function moveFolder(id: ID, parentId: ID | null, subjectId: ID | null): boolean {
  const inside = descendants(list('folders'), id);
  if (parentId && inside.includes(parentId)) return false;
  void commit([
    ...inside.map((f) => put('folders', touch('folders', get('folders', f)!, f === id ? { parentId, subjectId } : { subjectId }))),
    ...list('resources').filter((r) => r.folderId && inside.includes(r.folderId)).map((r) => put('resources', touch('resources', r, { subjectId }))),
  ]);
  return true;
}

const TAGGED = ['items', 'notes', 'resources'] as const;
export const tagCounts = (s: Pick<ReturnType<typeof useData.getState>, 'items' | 'notes' | 'resources'>) => {
  const counts = new Map<string, number>();
  for (const t of TAGGED) for (const r of Object.values(s[t])) if (r.deletedAt === null) for (const tag of r.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => a.tag.localeCompare(b.tag));
};
/** Renames a tag everywhere, merging if the new name exists. Pass null to remove it. */
export const renameTag = (from: string, to: string | null) => {
  const target = to === null ? null : normalizeTag(to);
  return commit(TAGGED.flatMap((t) => list(t).filter((r) => r.tags.includes(from)).map((r) => {
    const tags = [...new Set(r.tags.flatMap((x) => (x === from ? (target ? [target] : []) : [x])))];
    return put(t, touch(t, r as Tables[typeof t], { tags }));
  })));
};

/* ── Notes ─────────────────────────────────────────────────────────────── */

const REVISION_GAP = 5 * 60_000;
const REVISION_LIMIT = 25;
/**
 * Saves a note and, every few minutes of editing, keeps the previous version for recovery.
 * `keep` keeps it regardless, for when another tab wrote something this editor never showed.
 */
export function saveNote(id: ID, patch: Partial<Note>, { keep = false } = {}): Promise<void> {
  const note = get('notes', id);
  if (!note) return Promise.resolve();
  const ops: Op[] = [];
  if (patch.content !== undefined && note.text.trim()) {
    const history = Object.values(useData.getState().revisions).filter((r) => r.noteId === id).sort((a, b) => b.createdAt - a.createdAt);
    // Most of a long note vanishing at once is usually a slip, so that version is kept as well.
    const slip = note.text.length > 200 && (patch.text ?? '').length < note.text.length / 2;
    if (keep || slip || !history[0] || Date.now() - history[0].createdAt > REVISION_GAP) {
      ops.push(put('revisions', build('revisions', { noteId: id, title: note.title, content: note.content, text: note.text })));
      for (const old of history.slice(REVISION_LIMIT - 1)) ops.push({ op: 'purge', table: 'revisions', id: old.id });
    }
  }
  ops.push(put('notes', touch('notes', note, patch)));
  // The editor reports its own failures, because there the words stay on screen instead of being undone.
  return commit(ops, { quiet: true });
}
/** Brings back an earlier version, first keeping the current one so the restore itself can be undone. */
export const restoreRevision = (id: ID, revision: { title: string; content: Note['content']; text: string }) => {
  const note = get('notes', id);
  if (!note) return Promise.resolve();
  const { title, content, text } = revision;
  return commit([
    put('revisions', build('revisions', { noteId: id, title: note.title, content: note.content, text: note.text })),
    put('notes', touch('notes', note, { title, content, text })),
  ]);
};
export const duplicateNote = (id: ID) => {
  const n = get('notes', id);
  if (!n) return null;
  const { id: _i, createdAt: _c, updatedAt: _u, deletedAt: _d, rev: _r, sample: _s, ...rest } = n;
  return create('notes', { ...rest, title: `${n.title || 'Untitled note'} (copy)`, pinned: false });
};

/** Applies new dates for one occurrence to its whole series, keeping skips and completions aligned. */
export function seriesDates(series: Item, occurrence: ISODate, start: ISODate | null, end: ISODate): Partial<Item> {
  const delta = diffDays(occurrence, start ?? end);
  const span = start ? diffDays(start, end) : 0;
  const from = anchorOf(series)!;
  const anchor = addDays(from, delta);
  // Months differ in length, so monthly and yearly dates are matched by month rather than by a number of days.
  const byMonth = series.repeat?.freq === 'monthly' || series.repeat?.freq === 'yearly';
  const months = (d: ISODate) => (Number(d.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(d.slice(5, 7)) - Number(from.slice(5, 7));
  const moved = (d: ISODate) => (byMonth ? addMonths(anchor, months(d)) : addDays(d, delta));
  const shiftDay = (d: number) => (((d + delta) % 7) + 7) % 7;
  return {
    start: start && anchor, end: addDays(anchor, span),
    repeat: series.repeat && { ...series.repeat, weekdays: series.repeat.weekdays.map(shiftDay) },
    skips: series.skips.map(moved),
    done: Object.fromEntries(Object.entries(series.done).map(([d, at]) => [moved(d), at])),
  };
}
