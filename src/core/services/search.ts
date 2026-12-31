import type { useData } from '../store';
import type { ID, Item, Resource, TableName } from '../types';

export interface SearchHit {
  key: string;
  table: Extract<TableName, 'items' | 'notes' | 'resources' | 'subjects' | 'folders'>;
  id: ID;
  /** What the person would call it: Assignment, Note, PDF, Link… */
  label: string;
  isTask: boolean;
  title: string;
  detail: string;
  color: string | null;
  score: number;
  updatedAt: number;
}

export const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** Folding long notes on every keystroke is the slow part, so each record's text is folded once per version. */
let folded = new WeakMap<object, string>();
const foldBody = (record: object, text: () => string) => {
  let s = folded.get(record);
  if (s === undefined) folded.set(record, (s = fold(text())));
  return s;
};

/** The words a record can be found by, besides its title and labels. */
const itemBody = (i: Item) => [i.description, i.notes, ...i.steps.map((x) => x.text), ...i.links.map((l) => `${l.label} ${l.url}`)].join(' ');
const resourceBody = (r: Resource) => `${r.description} ${r.url} ${r.fileName}`;

/** Title matches beat metadata, which beats body text. Every word must match somewhere. The body arrives folded. */
const scoreOf = (words: string[], title: string, meta: string, b: string): number => {
  let total = 0;
  const t = fold(title), m = fold(meta);
  for (const w of words) {
    const at = t.indexOf(w);
    if (at === 0) total += 12;
    else if (at > 0) total += /\W/.test(t[at - 1]) ? 9 : 5;
    else if (m.includes(w)) total += 4;
    else if (b.includes(w)) total += 2;
    else return 0;
  }
  return total;
};

const excerpt = (text: string, body: string, word: string) => {
  const at = body.indexOf(word);
  if (at < 0) return '';
  const from = Math.max(0, at - 30);
  return `${from > 0 ? '…' : ''}${text.slice(from, at + 70).replace(/\s+/g, ' ').trim()}…`;
};

type State = Pick<ReturnType<typeof useData.getState>, 'items' | 'notes' | 'resources' | 'subjects' | 'folders' | 'itemTypes' | 'categories'>;

export function search(state: State, query: string, limit = 40): SearchHit[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hits: SearchHit[] = [];
  const subject = (id: ID | null) => {
    const s = id ? state.subjects[id] : undefined;
    return s && s.deletedAt === null ? s : undefined;
  };
  const add = (h: Omit<SearchHit, 'key'>) => { if (h.score > 0) hits.push({ ...h, key: `${h.table}/${h.id}` }); };

  for (const i of Object.values(state.items)) {
    if (i.deletedAt !== null) continue;
    const s = subject(i.subjectId);
    const type = state.itemTypes[i.typeId];
    const text = itemBody(i);
    const body = foldBody(i, () => text);
    const open = i.completedAt === null;
    const score = scoreOf(words, i.title, `${type?.name ?? ''} ${s?.name ?? ''} ${i.location} ${i.tags.join(' ')}`, body);
    add({ table: 'items', id: i.id, label: type?.name ?? 'Task', isTask: type?.tracksCompletion ?? true, title: i.title, detail: [s?.name, i.location, excerpt(text, body, words[0])].filter(Boolean).join(' · '), color: s?.color ?? type?.color ?? null, score: score && score + (open ? 1 : 0), updatedAt: i.updatedAt });
  }
  for (const n of Object.values(state.notes)) {
    if (n.deletedAt !== null) continue;
    const s = subject(n.subjectId);
    const body = foldBody(n, () => n.text);
    add({ table: 'notes', id: n.id, label: 'Note', isTask: false, title: n.title || 'Untitled note', detail: [s?.name, (excerpt(n.text, body, words[0]) || n.text.slice(0, 80)).replace(/\s*\n\s*/g, ' · ')].filter(Boolean).join(' · '), color: s?.color ?? null, score: scoreOf(words, n.title, `note ${s?.name ?? ''} ${n.topic} ${state.categories[n.categoryId ?? '']?.name ?? ''} ${n.tags.join(' ')}`, body), updatedAt: n.updatedAt });
  }
  for (const r of Object.values(state.resources)) {
    if (r.deletedAt !== null) continue;
    const s = subject(r.subjectId);
    const label = r.kind === 'link' ? 'Link' : (r.fileName.split('.').pop() ?? 'File').toUpperCase().slice(0, 5);
    add({ table: 'resources', id: r.id, label, isTask: false, title: r.name, detail: [s?.name, r.description || r.url || r.fileName].filter(Boolean).join(' · '), color: s?.color ?? null, score: scoreOf(words, r.name, `${label} ${r.kind} ${s?.name ?? ''} ${r.topic} ${state.folders[r.folderId ?? '']?.name ?? ''} ${state.categories[r.categoryId ?? '']?.name ?? ''} ${r.tags.join(' ')}`, foldBody(r, () => resourceBody(r))), updatedAt: r.updatedAt });
  }
  for (const s of Object.values(state.subjects)) if (s.deletedAt === null)
    add({ table: 'subjects', id: s.id, label: 'Subject', isTask: false, title: s.name, detail: s.teacher, color: s.color, score: scoreOf(words, s.name, `${s.teacher} ${s.room}`, ''), updatedAt: s.updatedAt });
  for (const f of Object.values(state.folders)) if (f.deletedAt === null)
    add({ table: 'folders', id: f.id, label: f.kind[0].toUpperCase() + f.kind.slice(1), isTask: false, title: f.name, detail: subject(f.subjectId)?.name ?? '', color: subject(f.subjectId)?.color ?? null, score: scoreOf(words, f.name, subject(f.subjectId)?.name ?? '', ''), updatedAt: f.updatedAt });

  return hits.sort((a, b) => b.score - a.score || b.updatedAt - a.updatedAt).slice(0, limit);
}

/* ── Looking after the index ──────────────────────────────────────────── */

const searchable = (s: State): [object, () => string, string][] => [
  ...Object.values(s.items).filter((r) => r.deletedAt === null).map((r): [object, () => string, string] => [r, () => itemBody(r), r.title]),
  ...Object.values(s.notes).filter((r) => r.deletedAt === null).map((r): [object, () => string, string] => [r, () => r.text, r.title]),
  ...Object.values(s.resources).filter((r) => r.deletedAt === null).map((r): [object, () => string, string] => [r, () => resourceBody(r), r.name]),
];
export interface IndexHealth { records: number; indexed: number; /** Entries that don't match their record. */ stale: number; /** Records tried by title, and how many search didn't find. */ tried: number; lost: number; ms: number }
/** Compares the index with the records, and looks a few of them up. */
export function checkIndex(s: State): IndexHealth {
  const rows = searchable(s);
  const indexed = rows.filter(([r]) => folded.has(r));
  const stale = indexed.filter(([r, text]) => folded.get(r) !== fold(text())).length;
  const from = performance.now();
  // Spread over everything, not just the first few.
  const step = Math.max(1, Math.floor(rows.length / 20));
  const probes = rows.filter(([, , title], i) => i % step === 0 && /[\p{L}\d]/u.test(title)).slice(0, 20);
  const lost = probes.filter(([r, , title]) => !search(s, title, 1000).some((h) => h.id === (r as { id: ID }).id)).length;
  return { records: rows.length, indexed: rows.filter(([r]) => folded.has(r)).length, stale, tried: probes.length, lost, ms: (performance.now() - from) / Math.max(1, probes.length) };
}
/** Forgets the index and builds it again from the records. */
export function rebuildIndex(s: State): number {
  folded = new WeakMap();
  const rows = searchable(s);
  for (const [r, text] of rows) foldBody(r, text);
  return rows.length;
}
