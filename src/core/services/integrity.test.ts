import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULTS } from '../preferences';
import { DATA_VERSION, defaultTypes, migrate, normalizeSnapshot, TYPE } from '../schema';
import { clearErrors, noteError, scrub, useErrors } from '../state/errors';
import { ADMIN_EVENTS, clearAdminLog, logAdmin, useAdminLog } from '../state/adminLog';
import { MemoryAdapter } from '../storage/memory';
import { currentSnapshot, flush, get, initStore, list, useData } from '../store';
import type { Item } from '../types';
import { createBackup, readBackup } from './backup';
import { addDemo } from './demo';
import { buildReport, countData } from './diagnostics';
import { checkIntegrity, deleteLoose, recoverLoose, repairLinks } from './integrity';
import { build, create } from './records';
import { checkIndex, rebuildIndex, search } from './search';

let disk: MemoryAdapter;
beforeEach(async () => { disk = new MemoryAdapter(); await initStore(disk); });
const state = (r: Awaited<ReturnType<typeof checkIntegrity>>, id: string) => r.findings.find((f) => f.id === id)!;

describe('integrity check', () => {
  it('finds nothing wrong with healthy data, and says when it is only in memory', async () => {
    create('items', { title: 'fine', end: '2026-03-02' });
    const r = await checkIntegrity();
    expect(r.findings.filter((f) => f.state !== 'ok').map((f) => f.id)).toEqual(['storage']);
  });
  it('finds broken links, and repairing removes only the links', async () => {
    const i = create('items', { title: 'keep me', end: '2026-03-02' });
    await flush();
    await disk.commit([{ op: 'put', table: 'items', value: { ...get('items', i.id)!, subjectId: 'gone', resourceIds: ['gone-too'] } }]);
    expect(state(await checkIntegrity(), 'links')).toMatchObject({ state: 'warn', count: 1 });
    expect(await repairLinks()).toBe(1);
    const after = (await disk.loadAll()).snapshot.items.find((x) => x.id === i.id)!;
    expect(after).toMatchObject({ title: 'keep me', end: '2026-03-02', subjectId: null, resourceIds: [] });
    expect(state(await checkIntegrity(), 'links').state).toBe('ok');
  });
  it('finds files without a record, and can bring them back or delete them', async () => {
    await disk.commit([{ op: 'putBlob', id: 'stray', blob: new Blob(['hello'], { type: 'text/plain' }) }]);
    expect((await checkIntegrity()).loose).toEqual(['stray']);
    expect(await recoverLoose()).toBe(1);
    expect(list('resources')[0]).toMatchObject({ fileName: 'recovered-1.txt', size: 5, blobId: 'stray' });
    expect((await checkIntegrity({ openFiles: true })).findings.filter((f) => ['loose', 'files'].includes(f.id)).map((f) => f.state)).toEqual(['ok', 'ok']);
    await disk.commit([{ op: 'putBlob', id: 'other', blob: new Blob(['x']) }]);
    expect(await deleteLoose()).toBe(1);
    expect(await disk.blobIds()).toEqual(['stray']);
  });
  it('finds a file whose contents are gone, and changes nothing by looking', async () => {
    create('resources', { kind: 'file', name: 'lost', fileName: 'lost.pdf', blobId: 'nope', size: 3 });
    await flush();
    const before = JSON.stringify((await disk.loadAll()).snapshot);
    const r = await checkIntegrity();
    expect(state(r, 'files')).toMatchObject({ state: 'bad', count: 1 });
    expect(JSON.stringify(r)).not.toContain('lost.pdf');
    expect(JSON.stringify((await disk.loadAll()).snapshot)).toBe(before);
  });
});

describe('search index', () => {
  it('reports its health and can be rebuilt', () => {
    create('items', { title: 'Orthodontist', typeId: TYPE.appointment, location: 'Main Street 5', end: '2026-03-02' });
    expect(search(useData.getState(), 'main street').map((h) => h.id)).toHaveLength(1);
    expect(checkIndex(useData.getState())).toMatchObject({ stale: 0, lost: 0, tried: 1 });
    expect(rebuildIndex(useData.getState())).toBe(1);
  });
});

describe('appointments in stored data', () => {
  const v2 = () => { const { reminder: _, ...i } = build('items', { title: 'Dentist', typeId: TYPE.appointment, end: '2026-03-02', startTime: '09:00', location: 'Elm Street' }); return i as Item; };
  const oldTypes = () => defaultTypes().map(({ icon: _, ...t }) => t);
  it('from 2.0 stay what they were and gain a reminder and an icon', () => {
    const old = v2();
    const { snapshot, dropped } = normalizeSnapshot(migrate({ items: [old], itemTypes: oldTypes() }, 2));
    expect(dropped).toBe(0);
    expect(snapshot.items).toEqual([{ ...old, reminder: 'default' }]);
    expect(snapshot.itemTypes.find((t) => t.id === TYPE.appointment)).toMatchObject({ name: 'Appointment', tracksCompletion: false, icon: expect.any(String) });
    expect(new Set(snapshot.itemTypes.map((t) => t.icon)).size).toBe(snapshot.itemTypes.length);
  });
  it('keep a type someone renamed or recolored', () => {
    const types = oldTypes().map((t) => (t.id === TYPE.appointment ? { ...t, name: 'Termin', color: '#123456' } : t));
    expect(normalizeSnapshot(migrate({ itemTypes: types }, 2)).snapshot.itemTypes.find((t) => t.id === TYPE.appointment)).toMatchObject({ name: 'Termin', color: '#123456' });
  });
  it('replace a reminder that makes no sense instead of losing the record', () => {
    const { snapshot, dropped } = normalizeSnapshot({ items: [{ ...v2(), reminder: 'yes' }, { ...v2(), id: 'b', reminder: -5 }, { ...v2(), id: 'c', reminder: 30 }], itemTypes: [{ ...defaultTypes()[0], icon: '<svg>' }] });
    expect(dropped).toBe(0);
    expect(snapshot.items.map((i) => i.reminder)).toEqual(['default', expect.anything(), 30]);
    expect(snapshot.itemTypes[0].icon).not.toContain('<');
  });
  it('survive a backup and restore with every field', async () => {
    const i = create('items', { title: 'Checkup', typeId: TYPE.appointment, start: '2026-03-02', end: '2026-03-03', startTime: '23:00', endTime: '00:30', location: 'Room 4', reminder: 1440, repeat: { freq: 'weekly', interval: 2, weekdays: [1], until: null } });
    await flush();
    const back = await readBackup((await createBackup(currentSnapshot(), DEFAULTS, disk)).file);
    expect(back.snapshot.items).toEqual([get('items', i.id)]);
    expect(back.about.dataVersion).toBe(DATA_VERSION);
  });
});

describe('what stays private', () => {
  const SECRETS = ['Zebra appointment', 'My secret diary', 'Hidden Lane 9', 'private.pdf', 'Quantum Club', 'Aloysius', 'hunter2-password', 'folder-of-mine', 'https://private.example/x'];
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
    vi.stubGlobal('__APP_VERSION__', '0.0.0'); vi.stubGlobal('__BUILD__', { commit: null, date: null, changed: false });
    vi.stubGlobal('innerWidth', 1); vi.stubGlobal('innerHeight', 1); vi.stubGlobal('devicePixelRatio', 1); vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36', language: 'en', onLine: true });
  });
  afterEach(() => { clearErrors(); clearAdminLog(); vi.unstubAllGlobals(); });

  it('the report has counts and no content', async () => {
    const [title, text, place, fileName, subject, , password, folder, url] = SECRETS;
    create('subjects', { name: subject }); create('folders', { name: folder });
    create('items', { title, notes: text, location: place, typeId: TYPE.appointment, end: '2026-03-02' });
    create('notes', { title: text, text }); create('resources', { kind: 'file', name: fileName, fileName, blobId: 'none' }); create('resources', { kind: 'link', name: url, url });
    noteError('storage', new Error(`Could not save "${title}" at ${url} with '${password}'`));
    const report = JSON.stringify(await buildReport({ integrity: await checkIntegrity(), index: checkIndex(useData.getState()) }));
    for (const s of SECRETS) expect(report, s).not.toContain(s);
    expect(JSON.parse(report)).toMatchObject({ browser: { name: 'Chrome 140.0 on macOS' }, counts: { appointments: 1, notes: 1, files: 1, links: 1, folders: 1 } });
  });
  it('errors are cleaned before they are kept', () => {
    expect(scrub('Bad token “My essay” in "note text" at blob:http://x/1 by a.b@c.de, id 1234567')).toBe('Bad token […] in […] at [address] by [email], id [number]');
    noteError('app', new Error('Unexpected token \'M\', "My secret diary" is not valid JSON'));
    noteError('app', new Error('Unexpected token \'M\', "My secret diary" is not valid JSON'));
    expect(useErrors.getState().list).toHaveLength(1);
    expect(localStorage.getItem('studyhub.errors')).not.toContain('diary');
  });
  it('the activity list keeps what happened, up to 200, and can be cleared', () => {
    for (let i = 0; i < 230; i++) logAdmin('integrity', `${i}`);
    expect(useAdminLog.getState().list).toHaveLength(200);
    expect(useAdminLog.getState().list.at(-1)).toMatchObject({ what: 'integrity', note: '229' });
    expect(ADMIN_EVENTS.unlock).toBeTruthy();
    clearAdminLog();
    expect(useAdminLog.getState().list.map((e) => e.what)).toEqual(['clear']);
  });
});

it('demo data is refused outside the test environment', async () => {
  await expect(addDemo()).rejects.toThrow(/test environment/);
  expect(countData()).toMatchObject({ tasks: 0, notes: 0 });
});
