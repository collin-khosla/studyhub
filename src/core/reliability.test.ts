import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULTS } from './preferences';
import { cleanDoc, normalizeSnapshot, repairReferences, TYPE } from './schema';
import { BackupError, compareBackup, createBackup, mergeBackup, readBackup } from './services/backup';
import { fingerprint, parkDraft, recoverDrafts } from './services/drafts';
import { create, createSaved, descendants, detach, endBefore, restore, saveNote, splitSeries, trash, update } from './services/records';
import { expand } from './services/recurrence';
import { readZip, unpack, writeZip } from './services/zip';
import { IndexedDbAdapter } from './storage/indexeddb';
import { MemoryAdapter } from './storage/memory';
import { commit, currentSnapshot, flush, get, initStore, list, replaceEverything, useData, useStorage } from './store';
import type { Op, RichDoc } from './types';

let n = 0;
const fresh = () => new IndexedDbAdapter(`rel-${++n}`);
const doc = (text: string): RichDoc => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
const daily = { freq: 'daily' as const, interval: 1, weekdays: [], until: null };

/** Memory storage whose next writes can be told to fail. */
async function flaky() {
  const a = new MemoryAdapter();
  await initStore(a);
  const real = a.commit.bind(a);
  let left = 0;
  a.commit = async (ops: Op[]) => { if (left > 0) { left--; throw new Error('disk'); } return real(ops); };
  const onDisk = async () => (await a.loadAll()).snapshot;
  return { a, onDisk, fail: (times: number) => { left = times; } };
}

describe('failed writes', () => {
  it('returns to what is really on disk after several failures in a row', async () => {
    const s = await flaky();
    const i = create('items', { title: 'one' });
    await flush();
    s.fail(9);
    const results = await Promise.allSettled([update('items', i.id, { title: 'two' }), update('items', i.id, { title: 'three' })]);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(get('items', i.id)!.title).toBe('one');
    expect((await s.onDisk()).items[0].title).toBe('one');
    expect(useStorage.getState().pending).toBe(0);
  });
  it('sends a failed change again with the later one that depends on it', async () => {
    const s = await flaky();
    const series = create('items', { title: 'series', end: '2026-01-05', repeat: daily });
    await flush();
    s.fail(1);
    detach(series.id, '2026-01-07', { title: 'moved' });
    await update('items', series.id, { title: 'renamed' });
    const disk = (await s.onDisk()).items;
    expect(disk.find((x) => x.id === series.id)).toMatchObject({ title: 'renamed', skips: ['2026-01-07'] });
    expect(disk.some((x) => x.title === 'moved')).toBe(true);
    expect(currentSnapshot().items).toHaveLength(2);
  });
  it('leaves unrelated changes alone', async () => {
    const s = await flaky();
    s.fail(1);
    const bad = createSaved('items', { title: 'bad' });
    const good = createSaved('items', { title: 'good' });
    expect(await bad).toBeNull();
    expect(await good).toMatchObject({ title: 'good' });
    expect(list('items').map((i) => i.title)).toEqual(['good']);
  });
});

describe('large files', () => {
  const SIZE = 19 * 1024 * 1024;
  const big = () => { const b = new Uint8Array(SIZE); for (let i = 0; i < SIZE; i += 4093) b[i] = i % 251; return new Blob([b], { type: 'video/mp4' }); };
  let db: IndexedDbAdapter;
  beforeEach(async () => { db = fresh(); await initStore(db); });
  /** Looks at, or changes, what is stored without going through the app. */
  const raw = <T>(work: (blobs: IDBObjectStore) => IDBRequest<T>) => new Promise<T>((ok, no) => {
    const open = indexedDB.open(`rel-${n}`);
    open.onsuccess = () => { const q = work(open.result.transaction('blobs', 'readwrite').objectStore('blobs')); q.onsuccess = () => { open.result.close(); ok(q.result); }; q.onerror = () => no(q.error); };
  });
  const keys = async () => (await raw((s) => s.getAllKeys())).map(String);
  it('are stored in pieces and come back whole', async () => {
    const file = big();
    await commit([{ op: 'putBlob', id: 'film', blob: file }]);
    expect(await keys()).toEqual(['film', 'film/0', 'film/1', 'film/2']);
    expect(await db.blobIds()).toEqual(['film']);
    const back = (await db.getBlob('film'))!;
    expect([back.size, back.type]).toEqual([SIZE, 'video/mp4']);
    const [a, b] = [new Uint8Array(await back.arrayBuffer()), new Uint8Array(await file.arrayBuffer())];
    expect(a.every((v, i) => v === b[i])).toBe(true);
    await commit([{ op: 'purgeBlob', id: 'film' }]);
    expect(await keys()).toEqual([]);
  });
  it('leave nothing behind when the file vanishes halfway', async () => {
    const file = big();
    const slice = file.slice.bind(file);
    file.slice = (from, to, type) => { if (from! > 0) throw new DOMException('gone', 'NotReadableError'); return slice(from, to, type); };
    await expect(commit([{ op: 'putBlob', id: 'film', blob: file }])).rejects.toThrow();
    expect(await keys()).toEqual([]);
  });
  it('are cleaned up later if the tab was closed during the upload', async () => {
    await commit([{ op: 'putBlob', id: 'whole', blob: big() }]);
    await raw((s) => s.put(new ArrayBuffer(8), 'cut/0'));
    await db.tidy();
    expect(await keys()).toEqual(['whole', 'whole/0', 'whole/1', 'whole/2']);
  });
  it('stored by version 1 as one piece still open', async () => {
    await raw((s) => s.put({ type: 'text/plain', data: new TextEncoder().encode('from before').buffer }, 'v1'));
    expect(await (await db.getBlob('v1'))!.text()).toBe('from before');
  });
});

describe('the database', () => {
  it('reopens by itself when the browser drops the connection', async () => {
    const db = fresh();
    await initStore(db);
    (db as unknown as { db: IDBDatabase }).db.close();
    const i = await createSaved('items', { title: 'still here' });
    db.close();
    expect((await db.loadAll()).snapshot.items.map((x) => x.id)).toEqual([i!.id]);
  });
  it('upgrades 1.0 data once, keeps every record, and writes the result back', async () => {
    const db = fresh();
    await initStore(db);
    const kept = create('items', { title: 'From 1.0', typeId: TYPE.event, end: '2026-12-31' });
    await flush();
    // Put it back exactly as version 1.0 stored it: no location, no reminder, data version 1.
    const { location: _, reminder: __, ...old } = get('items', kept.id)!;
    const raw = (db as unknown as { db: { transaction: (s: string[], m: string) => { objectStore: (n: string) => { put: (v: unknown, k?: string) => void }; done: Promise<void> } } }).db;
    const tx = raw.transaction(['items', 'meta'], 'readwrite');
    tx.objectStore('items').put(old);
    tx.objectStore('meta').put(1, 'dataVersion');
    await tx.done;
    db.close();

    await initStore(db);
    expect(get('items', kept.id)).toEqual({ ...old, location: '', reminder: 'default' });
    const disk = await db.loadAll();
    expect(disk.version).toBe(3);
    expect(disk.snapshot.items[0]).toEqual({ ...old, location: '', reminder: 'default' });
  });
  it('refuses data from a newer version instead of stripping it', async () => {
    const db = fresh();
    await initStore(db);
    const load = db.loadAll.bind(db);
    db.loadAll = async () => ({ ...(await load()), version: 99 });
    await expect(initStore(db)).rejects.toMatchObject({ reason: 'newer' });
  });
  it('never replaces what is there when only the types are missing', async () => {
    const db = fresh();
    await initStore(db);
    await update('subjects', 'subject-science', { name: 'Biology' });
    await commit(list('itemTypes').map((t) => ({ op: 'purge', table: 'itemTypes', id: t.id })));
    db.close();
    await initStore(db);
    expect(get('subjects', 'subject-science')!.name).toBe('Biology');
    expect(list('itemTypes')).toHaveLength(8);
  });
  it('keeps the old data whole when replacing it is interrupted', async () => {
    const db = fresh();
    await initStore(db);
    await commit([{ op: 'putBlob', id: 'old', blob: new Blob(['old']) }]);
    create('items', { title: 'Mine' });
    await flush();
    const real = db.commit.bind(db);
    let calls = 0;
    db.commit = (ops) => (++calls === 2 ? Promise.reject(new Error('power cut')) : real(ops));
    const blobs = new Map([['x1', new Blob(['1'])], ['x2', new Blob(['2'])]]);
    await expect(replaceEverything({ ...currentSnapshot(), items: [] }, blobs)).rejects.toThrow();
    expect((await db.loadAll()).snapshot.items.map((i) => i.title)).toEqual(['Mine']);
    expect(await db.blobIds()).toEqual(['old']);
    expect(list('items')).toHaveLength(1);
  });
});

describe('backups', () => {
  const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 1, 2, 3]);
  const seed = async () => {
    const db = fresh();
    await initStore(db);
    await commit([{ op: 'putBlob', id: 'pdf', blob: new Blob([PDF], { type: 'application/pdf' }) }]);
    create('resources', { name: 'Syllabus', fileName: 's.pdf', mime: 'application/pdf', blobId: 'pdf', size: 7 });
    create('items', { title: 'Study group', typeId: TYPE.event, end: '2027-01-02', location: 'Irvine Public Library' });
    await flush();
    return db;
  };
  it('notices a file that was damaged after the backup was made', async () => {
    const db = await seed();
    const { file, missing } = await createBackup(currentSnapshot(), DEFAULTS, db);
    expect(missing).toBe(0);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const at = bytes.findIndex((_, i) => PDF.every((b, k) => bytes[i + k] === b));
    bytes[at + 5] ^= 0xff;
    const back = await readBackup(new Blob([bytes]));
    expect(back).toMatchObject({ damagedFiles: 1, missingFiles: 0 });
    expect(back.blobs.size).toBe(0);
    expect(back.snapshot.items[0].location).toBe('Irvine Public Library');
  });
  it('refuses a backup that was cut short or whose records were altered', async () => {
    const db = await seed();
    const { file } = await createBackup(currentSnapshot(), DEFAULTS, db);
    await expect(readBackup(file.slice(0, file.size - 400))).rejects.toBeInstanceOf(BackupError);
    const e = (await readZip(file)).get('data.json')!;
    const bytes = new Uint8Array(await file.arrayBuffer());
    bytes[e.offset + 60] ^= 0xff;
    await expect(readBackup(new Blob([bytes]))).rejects.toThrow(/data\.json can’t be read/);
  });
  it('says how many files had already lost their contents', async () => {
    const db = await seed();
    await commit([{ op: 'purgeBlob', id: 'pdf' }]);
    const { file, missing } = await createBackup(currentSnapshot(), DEFAULTS, db);
    expect(missing).toBe(1);
    expect(await readBackup(file)).toMatchObject({ missingFiles: 1 });
  });
  it('explains what combining would do, and undoes it completely if it fails', async () => {
    const db = await seed();
    const backup = await readBackup((await createBackup(currentSnapshot(), DEFAULTS, db)).file);
    const [item] = list('items');
    await new Promise((r) => setTimeout(r, 3));
    await trash([{ table: 'items', id: item.id }]);
    expect(compareBackup(currentSnapshot(), backup.snapshot)).toMatchObject({ added: 0, updated: 0, deleted: 1 });

    const other = fresh();
    await initStore(other);
    expect(compareBackup(currentSnapshot(), backup.snapshot)).toMatchObject({ added: 2, updated: 0, kept: 0 });
    const real = other.commit.bind(other);
    other.commit = (ops) => (ops.some((o) => o.op === 'put') ? Promise.reject(new DOMException('full', 'QuotaExceededError')) : real(ops));
    await expect(mergeBackup(backup, other)).rejects.toMatchObject({ reason: 'quota' });
    expect([list('items').length, await other.blobIds()]).toEqual([0, []]);
    other.commit = real;
    await mergeBackup(backup, other);
    expect([list('items')[0].location, await other.blobIds()]).toEqual(['Irvine Public Library', ['pdf']]);
  });
  it('reads compressed entries from other tools and stops at a false size', async () => {
    const zip = await writeZip((async function* () { yield { name: 'a.txt', data: new Blob(['a'.repeat(5000)]), compress: true }; })());
    const e = (await readZip(zip)).get('a.txt')!;
    expect(e.packed).toBeLessThan(200);
    expect(await (await unpack(zip, e)).text()).toBe('a'.repeat(5000));
    await expect(unpack(zip, { ...e, size: 100 })).rejects.toThrow();
  });
});

describe('untrusted content', () => {
  it('survives folder loops and cuts links that lead nowhere', () => {
    const { snapshot } = normalizeSnapshot({ folders: [{ id: 'a', parentId: 'b' }, { id: 'b', parentId: 'a' }, { id: 'c', parentId: 'gone' }], items: [{ id: 'i', title: 'x', subjectId: 'gone', resourceIds: ['gone'] }] });
    expect(descendants(snapshot.folders, 'a').sort()).toEqual(['a', 'b']);
    const s = repairReferences(snapshot);
    expect(s.folders.filter((f) => f.parentId === null).length).toBeGreaterThanOrEqual(2);
    expect(s.items[0]).toMatchObject({ subjectId: null, resourceIds: [] });
  });
  it('keeps the words of a note and drops everything the editor would not write itself', () => {
    const clean = JSON.stringify(cleanDoc({ type: 'doc', content: [
      { type: 'paragraph', attrs: { onclick: 'x()' }, content: [{ type: 'text', text: 'link', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }, { type: 'bold' }] }] },
      { type: 'iframe', attrs: { src: 'https://evil.example' } }, { type: 'callout', content: [{ type: 'text', text: 'kept words' }] },
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'ok', marks: [{ type: 'link', attrs: { href: 'https://ok.org', onclick: 'x' } }] }] }] }));
    expect(clean).not.toMatch(/javascript|iframe|onclick|evil/);
    expect(clean).toContain('kept words');
    expect(clean).toContain('https://ok.org/');
    expect(clean).toContain('"level":2');
  });
});

describe('deleting and restoring', () => {
  it('brings a folder back with what went with it, but not with what was deleted before', async () => {
    await initStore(fresh());
    const a = create('folders', { name: 'A' });
    const b = create('folders', { name: 'B', parentId: a.id });
    const inside = create('resources', { name: 'in', folderId: b.id });
    const earlier = create('resources', { name: 'earlier', folderId: b.id });
    await trash([{ table: 'resources', id: earlier.id }]);
    await new Promise((r) => setTimeout(r, 3));
    await trash([{ table: 'folders', id: a.id }, { table: 'folders', id: b.id }, { table: 'resources', id: inside.id }]);
    expect(list('resources')).toHaveLength(0);
    await restore([{ table: 'folders', id: a.id }]);
    expect([list('folders').length, list('resources').map((r) => r.name)]).toEqual([2, ['in']]);
  });
});

describe('repeating items', () => {
  const days = (id: string) => expand([get('items', id)!], '2026-01-01', '2026-01-12').map((o) => o.date.slice(8));
  it('changes one occurrence and all later ones, keeping the past as it was', async () => {
    await initStore(fresh());
    const s = create('items', { title: 'Class', typeId: TYPE.event, start: '2026-01-05', end: '2026-01-05', location: 'Room 1', repeat: { ...daily, until: '2026-01-10' }, skips: ['2026-01-06', '2026-01-09'] });
    const note = create('notes', { title: 'n', itemIds: [s.id] });
    const later = splitSeries(s.id, '2026-01-08', { location: 'Room 2' })!.item;
    expect([days(s.id), days(later.id)]).toEqual([['05', '07'], ['08', '10']]);
    expect([get('items', s.id)!.location, get('items', later.id)!.location]).toEqual(['Room 1', 'Room 2']);
    expect(get('notes', note.id)!.itemIds).toEqual([s.id, later.id]);
    await endBefore(later.id, '2026-01-10');
    expect(days(later.id)).toEqual(['08']);
  });
  it('can stop repeating from one occurrence on', async () => {
    await initStore(fresh());
    const s = create('items', { title: 'Vocab', end: '2026-01-05', repeat: daily, done: { '2026-01-05': 1 } });
    const last = splitSeries(s.id, '2026-01-08', { repeat: null })!.item;
    expect(last).toMatchObject({ end: '2026-01-08', repeat: null, skips: [], done: {} });
    expect(days(s.id)).toEqual(['05', '06', '07']);
    expect(get('items', s.id)!.done).toEqual({ '2026-01-05': 1 });
  });
});

describe('notes', () => {
  const store = new Map<string, string>();
  beforeEach(async () => {
    store.clear();
    // A Proxy because recovery lists the stored keys, as it does with the real thing.
    vi.stubGlobal('localStorage', new Proxy({}, {
      get: (_, k) => ({ getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, v: string) => void store.set(key, v), removeItem: (key: string) => void store.delete(key) })[k as string],
      ownKeys: () => [...store.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
    }));
    await initStore(fresh());
  });
  afterEach(() => { vi.unstubAllGlobals(); });
  it('puts back writing that never reached the note, even after its details changed', async () => {
    const note = create('notes', { title: 'N', content: doc('one'), text: 'one' });
    parkDraft(note.id, { title: 'N', content: doc('one two'), text: 'one two', at: Date.now(), base: fingerprint('N', doc('one')) });
    await update('notes', note.id, { pinned: true });
    expect(await recoverDrafts()).toEqual({ restored: [note.id], archived: [] });
    expect(get('notes', note.id)).toMatchObject({ text: 'one two', pinned: true });
    expect(store.size).toBe(0);
  });
  it('keeps a stale draft as a version instead of overwriting newer writing', async () => {
    const note = create('notes', { title: 'N', content: doc('one'), text: 'one' });
    parkDraft(note.id, { title: 'N', content: doc('one, from tab A'), text: 'one, from tab A', at: Date.now(), base: fingerprint('N', doc('one')) });
    await saveNote(note.id, { content: doc('one, from tab B'), text: 'one, from tab B' });
    expect(await recoverDrafts()).toEqual({ restored: [], archived: [note.id] });
    expect(get('notes', note.id)!.text).toBe('one, from tab B');
    expect(list('revisions').map((r) => r.text)).toContain('one, from tab A');
  });
  it('drops drafts of notes that no longer exist', async () => {
    parkDraft('gone', { title: '', content: doc('x'), text: 'x', at: 1, base: '' });
    expect(await recoverDrafts()).toEqual({ restored: [], archived: [] });
    expect(store.size).toBe(0);
  });
  it('keeps a version when most of a long note disappears in one go', async () => {
    const long = 'word '.repeat(100);
    const note = create('notes', { title: 'N', content: doc(long), text: long });
    await saveNote(note.id, { content: doc(`${long}!`), text: `${long}!` });
    expect(list('revisions')).toHaveLength(1);
    await saveNote(note.id, { content: doc('w'), text: 'w' });
    expect(list('revisions').some((r) => r.text === `${long}!`)).toBe(true);
  });
  it('says nothing about undoing when the editor still holds the words', async () => {
    const s = await flaky();
    const note = create('notes', { title: 'N' });
    await flush();
    s.fail(1);
    await expect(saveNote(note.id, { text: 'x' })).rejects.toMatchObject({ name: 'StorageError' });
    expect(useData.getState().notes[note.id].text).toBe('');
  });
});
