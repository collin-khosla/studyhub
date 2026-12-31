import { isISODate, isTime } from './dates';
import { newId } from './id';
import {
  TABLES, type BaseRecord, type Category, type Folder, type FocusSession, type Item, type ItemType, type LinkRef,
  type Note, type NoteRevision, type Recurrence, type Reminder, type Resource, type Snapshot, type Subject, type TableName, type Tables,
} from './types';

/** 2 added Item.location. 3 added Item.reminder and ItemType.icon. */
export const DATA_VERSION = 3;
export const emptySnapshot = (): Snapshot => ({
  items: [], itemTypes: [], subjects: [], categories: [], folders: [], resources: [], notes: [], revisions: [], sessions: [],
});

/* ── Defaults ─────────────────────────────────────────────────────────── */

export const PALETTE = [
  { name: 'Ballpoint', hex: '#2F55D4' }, { name: 'Lagoon', hex: '#0B7F92' }, { name: 'Pine', hex: '#1C8258' },
  { name: 'Moss', hex: '#5E7D1E' }, { name: 'Ochre', hex: '#B4770C' }, { name: 'Rust', hex: '#C2571A' },
  { name: 'Vermilion', hex: '#D13F2B' }, { name: 'Rose', hex: '#C73866' }, { name: 'Plum', hex: '#8A3B8F' },
  { name: 'Graphite', hex: '#56645F' },
] as const;

export const TYPE = {
  assignment: 'type-assignment', homework: 'type-homework', project: 'type-project', exam: 'type-exam',
  task: 'type-task', event: 'type-event', activity: 'type-activity', appointment: 'type-appointment',
} as const;

/** Names only. The interface decides how each one is drawn. */
export const TYPE_ICONS = [
  'clipboard', 'book', 'blocks', 'graduation', 'check', 'people', 'trophy', 'appointment', 'calendar', 'star', 'health', 'work', 'music', 'travel', 'food', 'home', 'phone', 'flag',
] as const;
export type TypeIcon = (typeof TYPE_ICONS)[number];

const base = (id: string): BaseRecord => ({ id, createdAt: 0, updatedAt: 0, deletedAt: null, rev: 0 });

/** Fixed ids: two devices that start separately still agree on what "Assignment" and "Science" are. */
export const defaultTypes = (): ItemType[] =>
  ([
    [TYPE.assignment, 'Assignment', '#2F55D4', 'clipboard', true, false], [TYPE.homework, 'Homework', '#0B7F92', 'book', true, false],
    [TYPE.project, 'Project', '#8A3B8F', 'blocks', true, false], [TYPE.exam, 'Exam', '#D13F2B', 'graduation', true, true],
    [TYPE.task, 'Task', '#56645F', 'check', true, false], [TYPE.event, 'Event', '#1C8258', 'people', false, false],
    [TYPE.activity, 'Extracurricular', '#B4770C', 'trophy', false, false], [TYPE.appointment, 'Appointment', '#C73866', 'appointment', false, false],
  ] as const).map(([id, name, color, icon, tracksCompletion, expires], order) => ({
    ...base(id), name, color, icon, tracksCompletion, expires, builtIn: true, order,
  }));
/** The icon a type gets when it has none of its own yet. */
const iconFor = (id: unknown, task: unknown): TypeIcon => (defaultTypes().find((t) => t.id === id)?.icon as TypeIcon | undefined) ?? (task === true ? 'check' : 'calendar');

export const defaultSubjects = (): Subject[] =>
  [['mathematics', 'Mathematics', '#2F55D4'], ['english', 'English', '#C73866'], ['science', 'Science', '#1C8258'],
    ['history', 'History', '#B4770C'], ['languages', 'Foreign Languages', '#0B7F92'], ['other', 'Other', '#56645F'],
  ].map(([id, name, color], order) => ({ ...base(`subject-${id}`), name, color, teacher: '', room: '', order }));

export const defaultCategories = (): Category[] =>
  ['Lecture', 'Worksheet', 'Reading', 'Reference', 'Past paper', 'Lab'].map((name, order) => ({
    ...base(`category-${name.toLowerCase().replace(' ', '-')}`), name, order,
  }));

export const starterSnapshot = (): Snapshot => ({
  ...emptySnapshot(), itemTypes: defaultTypes(), subjects: defaultSubjects(), categories: defaultCategories(),
});

/* ── Normalisers ──────────────────────────────────────────────────────────
   Every record read from disk or a backup passes through these, so the rest of
   the app can trust its types even if a file was edited or came from an older version. */

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 20_000) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const bool = (v: unknown) => v === true;
const ref = (v: unknown) => (typeof v === 'string' && v ? v : null);
const refs = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && !!x))] : []);
const oneOf = <T extends string>(v: unknown, all: readonly T[], d: T): T => (all.includes(v as T) ? (v as T) : d);
const date = (v: unknown) => (isISODate(v) ? v : null);
const time = (v: unknown) => (isTime(v) ? v : null);
const color = (v: unknown) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : '#56645F');
const doc = (v: unknown) => (isObj(v) && v.type === 'doc' ? (v as Note['content']) : null);

export const MAX_LOCATION = 200;
/** One tidy line: pasted addresses often arrive with line breaks and doubled spaces. */
export const cleanLocation = (v: unknown) => str(v, 2000).replace(/\s+/g, ' ').trim().slice(0, MAX_LOCATION).trim();

export const normalizeTag = (t: string) => t.trim().replace(/^#/, '').replace(/\s+/g, ' ').slice(0, 40);
const tags = (v: unknown) => [...new Set(refs(v).map(normalizeTag).filter(Boolean))];

/** Only web and mail links are ever stored or opened. Rejects javascript:, data: and friends. */
export const safeUrl = (raw: unknown): string | null => {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const text = raw.trim();
  const candidate = /^[a-z][a-z\d+.-]*:/i.test(text) && !/^[\w.-]+:\d+(\/|$)/.test(text) ? text : `https://${text}`;
  try {
    const u = new URL(candidate);
    if (u.protocol === 'mailto:') return u.href;
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return u.hostname.includes('.') || u.hostname === 'localhost' ? u.href : null;
  } catch {
    return null;
  }
};

const links = (v: unknown): LinkRef[] =>
  (Array.isArray(v) ? v : []).flatMap((l) => {
    const url = isObj(l) ? safeUrl(l.url) : null;
    return url ? [{ id: str((l as Raw).id) || newId(), label: str((l as Raw).label, 200), url }] : [];
  });

/** Two weeks. Longer than that is a second event rather than a reminder. */
export const MAX_REMINDER = 14 * 1440;
const reminder = (v: unknown): Reminder => (v === 'off' ? v : typeof v === 'number' && Number.isFinite(v) ? Math.min(MAX_REMINDER, Math.max(0, Math.round(v))) : 'default');

const repeat = (v: unknown): Recurrence | null =>
  isObj(v)
    ? {
        freq: oneOf(v.freq, ['daily', 'weekly', 'monthly', 'yearly'], 'weekly'),
        interval: Math.min(99, Math.max(1, Math.round(num(v.interval, 1)))),
        weekdays: (Array.isArray(v.weekdays) ? v.weekdays : []).filter((d): d is number => Number.isInteger(d) && d >= 0 && d < 7),
        until: date(v.until),
      }
    : null;

const record = (r: Raw): BaseRecord | null =>
  typeof r.id === 'string' && r.id
    ? {
        id: r.id, createdAt: num(r.createdAt), updatedAt: num(r.updatedAt),
        deletedAt: typeof r.deletedAt === 'number' ? r.deletedAt : null, rev: num(r.rev), ...(r.sample === true && { sample: true }),
      }
    : null;

/** Keeps date invariants true: start <= end, times need a date, repeats need an anchor. */
export const tidyItem = (i: Item): Item => {
  let { start, end } = i;
  if (start && !end) end = start;
  if (start && end && start > end) [start, end] = [end, start];
  const dated = !!end;
  let { startTime, endTime } = i;
  if (!dated) startTime = endTime = null;
  if (startTime && endTime && (start ?? end) === end && endTime < startTime) [startTime, endTime] = [endTime, startTime];
  return { ...i, start, end, startTime, endTime, location: cleanLocation(i.location), repeat: dated ? i.repeat : null };
};

const normalizers: { [K in TableName]: (r: Raw, b: BaseRecord) => Tables[K] } = {
  items: (r, b) =>
    tidyItem({
      ...b, typeId: str(r.typeId) || TYPE.task, title: str(r.title, 500) || 'Untitled', description: str(r.description), notes: str(r.notes),
      subjectId: ref(r.subjectId), start: date(r.start), end: date(r.end), startTime: time(r.startTime), endTime: time(r.endTime),
      location: str(r.location, 2000), reminder: reminder(r.reminder),
      size: r.size === 'S' || r.size === 'M' || r.size === 'L' ? r.size : null,
      priority: oneOf(r.priority, ['auto', 'high', 'medium', 'low'], 'auto'),
      completedAt: typeof r.completedAt === 'number' ? r.completedAt : null,
      steps: (Array.isArray(r.steps) ? r.steps : []).filter(isObj).map((s) => ({ id: str(s.id) || newId(), text: str(s.text, 500), done: bool(s.done) })),
      links: links(r.links), resourceIds: refs(r.resourceIds), tags: tags(r.tags), repeat: repeat(r.repeat),
      skips: refs(r.skips).filter(isISODate),
      done: isObj(r.done) ? Object.fromEntries(Object.entries(r.done).filter((e): e is [string, number] => isISODate(e[0]) && typeof e[1] === 'number')) : {},
    }),
  itemTypes: (r, b) => ({
    ...b, name: str(r.name, 60) || 'Untitled type', color: color(r.color), icon: oneOf(r.icon, TYPE_ICONS, iconFor(r.id, r.tracksCompletion)), tracksCompletion: bool(r.tracksCompletion),
    expires: bool(r.expires), builtIn: bool(r.builtIn), order: num(r.order),
  }),
  subjects: (r, b) => ({ ...b, name: str(r.name, 80) || 'Untitled subject', color: color(r.color), teacher: str(r.teacher, 120), room: str(r.room, 80), order: num(r.order) }),
  categories: (r, b) => ({ ...b, name: str(r.name, 60) || 'Untitled', order: num(r.order) }),
  folders: (r, b) => ({ ...b, name: str(r.name, 120) || 'Untitled folder', kind: oneOf(r.kind, ['folder', 'course', 'unit', 'topic'], 'folder'), parentId: ref(r.parentId), subjectId: ref(r.subjectId) }),
  resources: (r, b) => ({
    ...b, kind: r.kind === 'link' ? 'link' : 'file', name: str(r.name, 300) || 'Untitled', description: str(r.description),
    fileName: str(r.fileName, 300), mime: str(r.mime, 200), size: num(r.size), blobId: ref(r.blobId), url: safeUrl(r.url) ?? '',
    thumb: typeof r.thumb === 'string' && /^data:image\/(webp|jpeg|png);base64,/.test(r.thumb) ? r.thumb : null,
    subjectId: ref(r.subjectId), folderId: ref(r.folderId), categoryId: ref(r.categoryId), topic: str(r.topic, 120), tags: tags(r.tags), favorite: bool(r.favorite),
  }),
  notes: (r, b) => ({
    ...b, title: str(r.title, 300), content: doc(r.content), text: str(r.text, 2_000_000), subjectId: ref(r.subjectId), categoryId: ref(r.categoryId),
    topic: str(r.topic, 120), tags: tags(r.tags), pinned: bool(r.pinned), favorite: bool(r.favorite), itemIds: refs(r.itemIds), resourceIds: refs(r.resourceIds),
  }),
  revisions: (r, b): NoteRevision => ({ ...b, noteId: str(r.noteId), title: str(r.title, 300), content: doc(r.content), text: str(r.text, 2_000_000) }),
  sessions: (r, b): FocusSession => ({ ...b, itemId: ref(r.itemId), subjectId: ref(r.subjectId), startedAt: num(r.startedAt), minutes: num(r.minutes), plannedMinutes: num(r.plannedMinutes) }),
} satisfies { [K in TableName]: (r: Raw, b: BaseRecord) => Tables[K] };

export type { Folder, Resource };

/** Cleans an untrusted snapshot. Returns how many entries had to be dropped so callers can say so. */
export const normalizeSnapshot = (input: unknown): { snapshot: Snapshot; dropped: number } => {
  const snapshot = emptySnapshot();
  let dropped = 0;
  const source = isObj(input) ? input : {};
  for (const t of TABLES) {
    const rows = Array.isArray(source[t]) ? (source[t] as unknown[]) : [];
    const seen = new Set<string>();
    for (const row of rows) {
      const b = isObj(row) ? record(row) : null;
      if (!b || seen.has(b.id)) { dropped++; continue; }
      seen.add(b.id);
      (snapshot[t] as unknown[]).push(normalizers[t](row as Raw, b));
    }
  }
  return { snapshot, dropped };
};

/* ── Rich text from outside ───────────────────────────────────────────── */

const NODES = new Set(['doc', 'paragraph', 'text', 'heading', 'bulletList', 'orderedList', 'listItem', 'taskList', 'taskItem', 'blockquote', 'codeBlock', 'horizontalRule', 'hardBreak', 'resource']);
const MARKS = new Set(['bold', 'italic', 'underline', 'strike', 'code', 'highlight', 'link']);
const ATTRS: Record<string, readonly string[]> = { heading: ['level'], orderedList: ['start'], taskItem: ['checked'], codeBlock: ['language'], resource: ['id'] };
/**
 * Keeps only what the editor itself can write. A note from a backup is untrusted, and one
 * unknown node would otherwise make the editor discard the entire note.
 */
export function cleanDoc(input: Note['content']): Note['content'] {
  const walk = (n: unknown, depth: number): Raw[] => {
    if (!isObj(n) || typeof n.type !== 'string' || depth > 60) return [];
    if (n.type === 'text') {
      const text = str(n.text, 2_000_000);
      const marks = (Array.isArray(n.marks) ? n.marks : []).flatMap((m): Raw[] => {
        if (!isObj(m) || !MARKS.has(String(m.type))) return [];
        if (m.type !== 'link') return [{ type: m.type }];
        const href = safeUrl(isObj(m.attrs) ? m.attrs.href : null);
        return href ? [{ type: 'link', attrs: { href } }] : [];
      });
      return text ? [{ type: 'text', text, ...(marks.length && { marks }) }] : [];
    }
    const content = (Array.isArray(n.content) ? n.content : []).flatMap((c) => walk(c, depth + 1));
    // The words inside something unrecognised are kept; only the wrapper goes.
    if (!NODES.has(n.type)) return content.length && content.every((c) => c.type === 'text' || c.type === 'hardBreak') ? [{ type: 'paragraph', content }] : content;
    const attrs = isObj(n.attrs) ? Object.fromEntries((ATTRS[n.type] ?? []).flatMap((k) => { const v = (n.attrs as Raw)[k]; return ['string', 'number', 'boolean'].includes(typeof v) ? [[k, v]] : []; })) : {};
    return [{ type: n.type, ...(Object.keys(attrs).length && { attrs }), ...(content.length && { content }) }];
  };
  return input ? ((walk(input, 0)[0] as Note['content']) ?? null) : null;
}

/** Cuts links to records that no longer exist, and folder loops, so nothing imported can be unreachable. */
export function repairReferences(s: Snapshot): Snapshot {
  const ids = Object.fromEntries(TABLES.map((t) => [t, new Set(s[t].map((r) => r.id))])) as Record<TableName, Set<string>>;
  const one = (t: TableName, id: string | null) => (id && ids[t].has(id) ? id : null);
  const many = (t: TableName, list: string[]) => list.filter((id) => ids[t].has(id));
  const parent = new Map(s.folders.map((f) => [f.id, one('folders', f.parentId)]));
  for (const f of s.folders) {
    const seen = new Set([f.id]);
    for (let at = parent.get(f.id); at; at = parent.get(at)) { if (seen.has(at)) { parent.set(f.id, null); break; } seen.add(at); }
  }
  return {
    ...s,
    items: s.items.map((i) => ({ ...i, typeId: ids.itemTypes.has(i.typeId) ? i.typeId : TYPE.task, subjectId: one('subjects', i.subjectId), resourceIds: many('resources', i.resourceIds) })),
    folders: s.folders.map((f) => ({ ...f, parentId: parent.get(f.id) ?? null, subjectId: one('subjects', f.subjectId) })),
    resources: s.resources.map((r) => ({ ...r, subjectId: one('subjects', r.subjectId), folderId: one('folders', r.folderId), categoryId: one('categories', r.categoryId) })),
    notes: s.notes.map((n) => ({ ...n, subjectId: one('subjects', n.subjectId), categoryId: one('categories', n.categoryId), itemIds: many('items', n.itemIds), resourceIds: many('resources', n.resourceIds) })),
    revisions: s.revisions.filter((r) => ids.notes.has(r.noteId)),
    sessions: s.sessions.map((x) => ({ ...x, itemId: one('items', x.itemId), subjectId: one('subjects', x.subjectId) })),
  };
}

/**
 * Record-level migrations, keyed by the version they upgrade from. Shared by disk loads and
 * backup imports. The upgraded records are written back in one transaction with the new version.
 */
const eachRow = (s: Raw, table: TableName, fn: (r: Raw) => Raw): Raw => ({ ...s, [table]: (Array.isArray(s[table]) ? s[table] : []).map((r: unknown) => (isObj(r) ? fn(r) : r)) });
const migrations: Record<number, (s: Raw) => Raw> = {
  1: (s) => eachRow(s, 'items', (r) => ({ location: '', ...r })),
  2: (s) => {
    const next = eachRow(eachRow(s, 'items', (r) => ({ reminder: 'default', ...r })), 'itemTypes', (r) => ({ icon: iconFor(r.id, r.tracksCompletion), ...r }));
    // Appointments were always one of the built-in types. A set of types without it was edited by hand.
    const types = next.itemTypes as unknown[];
    if (types.length && !types.some((t) => isObj(t) && t.id === TYPE.appointment)) next.itemTypes = [...types, { ...defaultTypes().find((t) => t.id === TYPE.appointment)!, order: types.length }];
    return next;
  },
};
export const migrate = (input: unknown, from: number): unknown => {
  let s = isObj(input) ? input : {};
  for (let v = from; v < DATA_VERSION; v++) s = migrations[v]?.(s) ?? s;
  return s;
};
