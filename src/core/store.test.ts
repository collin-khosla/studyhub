import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULTS, parsePreferences } from './preferences';
import { normalizeSnapshot, safeUrl, TYPE } from './schema';
import { BackupError, createBackup, mergeBackup, readBackup } from './services/backup';
import { buildTasks } from './services/priority';
import { create, detach, duplicateNote, emptyTrash, moveFolder, purge, renameTag, restore, saveNote, setDone, tagCounts, trash, update } from './services/records';
import { search } from './services/search';
import { IndexedDbAdapter } from './storage/indexeddb';
import { MemoryAdapter } from './storage/memory';
import { commit, currentSnapshot, flush, get, initStore, list, replaceEverything, useData, useStorage } from './store';

let n = 0;
let db: IndexedDbAdapter;
const reopen = async () => {
  await flush();
  db.close();
  await initStore((db = new IndexedDbAdapter(`test-${n}`)));
};
beforeEach(async () => { n++; await initStore((db = new IndexedDbAdapter(`test-${n}`))); });
const doc = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
const tasks = () => buildTasks(list('items'), useData.getState().itemTypes, { today: '2026-12-29', time: '12:00' });

describe('persistence', () => {
  it('starts with subjects and types, and keeps records across restarts', async () => {
    expect(list('subjects').map((s) => s.name)).toContain('Foreign Languages');
    const a = create('items', { title: 'Essay', typeId: TYPE.assignment, start: '2026-12-28', end: '2027-01-01', size: 'L' });
    await reopen();
    expect(get('items', a.id)).toEqual(a);
  });
  it('rolls back and reports when storage refuses a write', async () => {
    const memory = new MemoryAdapter();
    await initStore(memory);
    const kept = create('items', { title: 'Kept' });
    await flush();
    memory.failNext = new DOMException('full', 'QuotaExceededError');
    await expect(update('items', kept.id, { title: 'Lost' })).rejects.toMatchObject({ reason: 'quota' });
    expect(get('items', kept.id)?.title).toBe('Kept');
    memory.failNext = new Error('disk');
    const ghost = create('items', { title: 'Ghost' });
    await flush();
    expect(get('items', ghost.id)).toBeUndefined();
    expect(useStorage.getState().pending).toBe(0);
  });
  it('restores deleted records and purges files with their resource', async () => {
    const blob = new Blob(['hello'], { type: 'text/plain' });
    const r = create('resources', { name: 'Worksheet', fileName: 'w.txt', blobId: 'b1', size: 5 });
    await commit([{ op: 'putBlob', id: 'b1', blob }]);
    await trash([{ table: 'resources', id: r.id }]);
    expect(get('resources', r.id)).toBeUndefined();
    await restore([{ table: 'resources', id: r.id }]);
    expect(await (await db.getBlob('b1'))!.text()).toBe('hello');
    await trash([{ table: 'resources', id: r.id }]);
    await emptyTrash();
    expect(await db.getBlob('b1')).toBeNull();
  });
});

describe('one record, many apps', () => {
  it('completing in To-Do completes the calendar record itself', async () => {
    const a = create('items', { title: 'Lab report', typeId: TYPE.assignment, end: '2026-12-30', size: 'L' });
    expect(tasks()).toMatchObject([{ key: a.id, level: 'high', done: false }]);
    await setDone(a.id, true);
    expect(get('items', a.id)?.completedAt).toBeTypeOf('number');
    expect(tasks()[0].bucket).toBe('completed');
    expect(list('items')).toHaveLength(1);
  });
  it('completes and edits single occurrences without touching the series', async () => {
    const s = create('items', { title: 'Vocab', end: '2026-12-29', repeat: { freq: 'daily', interval: 1, weekdays: [], until: null } });
    await setDone(s.id, true, '2026-12-29');
    expect(Object.keys(get('items', s.id)!.done)).toEqual(['2026-12-29']);
    const single = detach(s.id, '2026-12-31', { title: 'Vocab test' })!.item;
    expect(single).toMatchObject({ title: 'Vocab test', end: '2026-12-31', repeat: null });
    expect(get('items', s.id)!.skips).toEqual(['2026-12-31']);
  });
  it('repairs backwards ranges and orphaned times', () => {
    expect(create('items', { title: 'a', start: '2027-01-05', end: '2027-01-01' })).toMatchObject({ start: '2027-01-01', end: '2027-01-05' });
    expect(create('items', { title: 'b', startTime: '10:00' }).startTime).toBeNull();
  });
  it('finds records by subject, name and content', async () => {
    create('resources', { name: 'Cell diagram', fileName: 'cells.pdf', subjectId: 'subject-science' });
    const note = create('notes', { title: 'Limits', text: 'Approaching a value asymptotically', subjectId: 'subject-mathematics' });
    const find = (q: string) => search(useData.getState(), q).map((h) => h.title);
    expect(find('science')).toEqual(expect.arrayContaining(['Science', 'Cell diagram']));
    expect(find('cell pdf')).toEqual(['Cell diagram']);
    expect(find('asymptot')).toEqual(['Limits']);
    expect(find('asymptot biology')).toEqual([]);
    await trash([{ table: 'notes', id: note.id }]);
    expect(find('asymptot')).toEqual([]);
  });
  it('renames, merges and removes tags everywhere', async () => {
    create('items', { title: 'a', tags: ['exam', 'revise'] });
    create('notes', { title: 'b', tags: ['exams'] });
    await renameTag('exam', 'exams');
    expect(tagCounts(useData.getState())).toEqual([{ tag: 'exams', count: 2 }, { tag: 'revise', count: 1 }]);
    await renameTag('exams', null);
    expect(tagCounts(useData.getState())).toEqual([{ tag: 'revise', count: 1 }]);
  });
  it('refuses to move a folder inside itself and refiles contents with it', () => {
    const a = create('folders', { name: 'A', subjectId: 'subject-science' });
    const b = create('folders', { name: 'B', subjectId: 'subject-science', parentId: a.id });
    const r = create('resources', { name: 'r', folderId: b.id, subjectId: 'subject-science' });
    expect(moveFolder(a.id, b.id, null)).toBe(false);
    expect(moveFolder(a.id, null, 'subject-history')).toBe(true);
    expect([get('folders', b.id)?.subjectId, get('resources', r.id)?.subjectId]).toEqual(['subject-history', 'subject-history']);
  });
});

describe('notes', () => {
  it('keeps earlier versions while editing and removes them on purge', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-29T10:00') });
    const note = create('notes', { title: 'N', content: doc('one'), text: 'one' });
    await saveNote(note.id, { content: doc('two'), text: 'two' });
    await saveNote(note.id, { content: doc('three'), text: 'three' });
    expect(list('revisions').map((r) => r.text)).toEqual(['one']);
    vi.setSystemTime(new Date('2026-12-29T10:06'));
    await saveNote(note.id, { content: doc('four'), text: 'four' });
    expect(list('revisions').map((r) => r.text).sort()).toEqual(['one', 'three']);
    expect(duplicateNote(note.id)).toMatchObject({ title: 'N (copy)', text: 'four' });
    await purge('notes', note.id);
    expect(list('revisions')).toHaveLength(0);
    vi.useRealTimers();
  });
});

describe('backup', () => {
  const seed = async () => {
    const r = create('resources', { name: 'Photo', fileName: 'p.png', mime: 'image/png', blobId: 'b2', size: 4, subjectId: 'subject-science' });
    await commit([{ op: 'putBlob', id: 'b2', blob: new Blob([new Uint8Array([1, 2, 3, 250])], { type: 'image/png' }) }]);
    const i = create('items', { title: 'Report', end: '2027-01-02', resourceIds: [r.id] });
    const note = create('notes', { title: 'Notes', content: doc('hi'), text: 'hi', itemIds: [i.id], resourceIds: [r.id] });
    await flush();
    return { r, i, note };
  };
  it('round-trips records, relationships, preferences and files into a clean database', async () => {
    const { r, i, note } = await seed();
    const prefs = parsePreferences({ appearance: { theme: 'dark', accent: '#0B7F92' }, entrance: { mode: 'pin', pin: { salt: 's', hash: 'h' } } });
    const { file } = await createBackup(currentSnapshot(), prefs, db);
    n++;
    await initStore((db = new IndexedDbAdapter(`test-${n}`)));
    expect(list('notes')).toHaveLength(0);
    const backup = await readBackup(file);
    await replaceEverything(backup.snapshot, backup.blobs);
    await reopen();
    expect(get('notes', note.id)).toMatchObject({ content: doc('hi'), itemIds: [i.id], resourceIds: [r.id] });
    expect(new Uint8Array(await (await db.getBlob('b2'))!.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 250]));
    expect(backup.prefs.appearance).toMatchObject({ theme: 'dark', accent: '#0B7F92' });
    expect(backup.prefs.entrance).toMatchObject({ mode: 'button', pin: null });
  });
  it('merges by most recent edit and keeps local-only records', async () => {
    const { i } = await seed();
    const backup = await readBackup((await createBackup(currentSnapshot(), DEFAULTS, db)).file);
    await new Promise((r) => setTimeout(r, 3));
    await update('items', i.id, { title: 'Edited after backup' });
    create('items', { title: 'Local only' });
    await flush();
    await mergeBackup(backup, db);
    await reopen();
    expect(list('items').map((x) => x.title).sort()).toEqual(['Edited after backup', 'Local only']);
    expect(await db.blobIds()).toEqual(['b2']);
  });
  it('rejects files that are not backups', async () => {
    await expect(readBackup(new Blob(['not a zip']))).rejects.toBeInstanceOf(BackupError);
  });
});

describe('untrusted input', () => {
  it('drops damaged records, cleans the rest and never keeps unsafe links', () => {
    const { snapshot, dropped } = normalizeSnapshot({
      items: [{ id: 'a', title: 5, end: '2026-02-31', size: 'XL', links: [{ url: 'javascript:alert(1)' }, { url: 'https://ok.org' }] }, { title: 'no id' }, null, { id: 'a' }],
      resources: [{ id: 'r', kind: 'link', url: 'data:text/html,x', thumb: 'https://track.er/x.png' }], notes: 'nope',
    });
    expect(dropped).toBe(3);
    expect(snapshot.items[0]).toMatchObject({ title: 'Untitled', end: null, size: null });
    expect(snapshot.items[0].links.map((l) => l.url)).toEqual(['https://ok.org/']);
    expect(snapshot.resources[0]).toMatchObject({ url: '', thumb: null });
  });
  it('accepts only web and mail links', () => {
    expect(safeUrl('example.com/a')).toBe('https://example.com/a');
    expect(safeUrl('localhost:3000/x')).toBe('https://localhost:3000/x');
    for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'blob:x', 'hello', '']) expect(safeUrl(bad)).toBeNull();
  });
  it('repairs preferences and appends new apps', () => {
    const p = parsePreferences({ appearance: { theme: 'neon', accent: 'red', textScale: 9 }, workspace: { appOrder: ['notes', 'ghost'] }, home: { widgets: [{ id: 'next', on: false }, { id: 'zzz' }] }, entrance: { mode: 'pin' } });
    expect(p.appearance).toMatchObject({ theme: 'system', accent: '#2F55D4', textScale: 1.25 });
    expect(p.workspace.appOrder[0]).toBe('notes');
    expect(p.workspace.appOrder).toHaveLength(8);
    expect(p.home.widgets[0]).toEqual({ id: 'next', on: false });
    expect(p.entrance.mode).toBe('button');
  });
});
