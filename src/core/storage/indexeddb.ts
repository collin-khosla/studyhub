import { openDB, type IDBPDatabase } from 'idb';
import { SPACE } from '../env';
import { DATA_VERSION, emptySnapshot } from '../schema';
import { TABLES, type ID, type Op, type Snapshot, type TableName } from '../types';
import { nameOf, StorageError, toStorageError, type StorageAdapter } from './adapter';

const SCHEMA_VERSION = 1;
const OPEN_TIMEOUT = 8000;

/**
 * File contents are stored as plain buffers. Safari refuses Blob values in
 * IndexedDB in some modes, private windows among them, and buffers work everywhere.
 */
interface StoredFile { type: string; data: ArrayBuffer }
/**
 * Browsers fail on single values of a hundred megabytes or so, some by crashing the tab. Larger files are
 * therefore stored in pieces, under `<id>/<number>`. This entry is written last, together with the record
 * the file belongs to, so a file that was interrupted halfway simply doesn't exist.
 */
interface SplitFile { type: string; size: number; parts: number }
const PART = 8 * 1024 * 1024;
const partKey = (id: ID, n: number) => `${id}/${n}`;
const partsOf = (id: ID) => IDBKeyRange.bound(`${id}/`, `${id}/\uffff`);
const pack = async (blob: Blob): Promise<StoredFile> => ({ type: blob.type, data: await blob.arrayBuffer() });
/** Held while pieces are being written, so another tab doesn't take them for leftovers. */
const LOCK = `${SPACE}-files`;
const whileStoring = <T>(work: () => Promise<T>): Promise<T> => (globalThis.navigator?.locks ? (navigator.locks.request(LOCK, { mode: 'shared' }, work) as Promise<T>) : work());

/** "Saved" should survive a power cut, so ask for data to reach the disk before a write counts as done. */
const DURABLE: IDBTransactionOptions = { durability: 'strict' };

const openError = (e: unknown): StorageError => {
  const name = nameOf(e);
  if (e instanceof StorageError) return e;
  if (name === 'VersionError') return new StorageError('This data was saved by a newer version of StudyHub.', 'newer', e);
  // SecurityError and friends mean the browser is refusing storage outright, so there is nothing stored to protect.
  if (typeof indexedDB === 'undefined' || !indexedDB || ['SecurityError', 'NotAllowedError', 'InvalidStateError', 'NotSupportedError', 'TypeError', 'ReferenceError'].includes(name))
    return new StorageError('This browser isn’t allowing StudyHub to store anything.', 'blocked', e);
  return new StorageError('The browser couldn’t open the place your work is stored.', 'unreadable', e);
};

export class IndexedDbAdapter implements StorageAdapter {
  readonly kind = 'indexeddb' as const;
  private db: IDBPDatabase | null = null;
  private opening: Promise<IDBPDatabase> | null = null;

  constructor(private readonly name: string = SPACE) {}

  async open() { await this.connect(); }

  /** Opens on demand. Browsers drop connections on their own, iOS most of all when an app sits in the background. */
  private connect(): Promise<IDBPDatabase> {
    if (this.db) return Promise.resolve(this.db);
    return (this.opening ??= this.openOnce().finally(() => { this.opening = null; }));
  }

  private async openOnce(): Promise<IDBPDatabase> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let late = false;
    const lost = () => { this.db = null; };
    const opened = (async () => openDB(this.name, SCHEMA_VERSION, {
      upgrade(db, from) {
        // Structural migrations go here, one guarded block per version.
        if (from < 1) {
          for (const table of TABLES) db.createObjectStore(table, { keyPath: 'id' });
          db.createObjectStore('blobs');
          db.createObjectStore('meta');
        }
      },
      // A newer version in another tab needs this one out of the way. The next write finds out it is outdated.
      blocking: (_from, _to, event) => { lost(); (event.target as IDBDatabase).close(); },
      terminated: lost,
    }))();
    try {
      const db = await Promise.race([
        opened,
        new Promise<never>((_, reject) => { timer = setTimeout(() => { late = true; reject(new StorageError('Another StudyHub tab is keeping the data busy.', 'busy')); }, OPEN_TIMEOUT); }),
      ]);
      return (this.db = db);
    } catch (e) {
      if (late) void opened.then((db) => db.close(), () => {});
      throw openError(e);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Runs one unit of work, and once more on a fresh connection if the old one had been dropped. */
  private async run<T>(work: (db: IDBPDatabase) => Promise<T>): Promise<T> {
    const db = await this.connect();
    try {
      return await work(db);
    } catch (e) {
      const dropped = nameOf(e) === 'InvalidStateError' || (nameOf(e) === 'UnknownError' && /connection|server lost/i.test(String((e as Error).message)));
      if (!dropped) throw e;
      try { db.close(); } catch { /* Already gone. */ }
      if (this.db === db) this.db = null;
      return work(await this.connect());
    }
  }

  async loadAll() {
    try {
      return await this.run(async (db) => {
        const tx = db.transaction([...TABLES, 'meta']);
        const snapshot = emptySnapshot();
        const [version] = await Promise.all([
          tx.objectStore('meta').get('dataVersion') as Promise<number | undefined>,
          ...TABLES.map(async (t) => {
            (snapshot[t] as unknown[]) = await tx.objectStore(t).getAll();
          }),
        ]);
        await tx.done;
        return { snapshot, version: version ?? 1 };
      });
    } catch (e) {
      throw e instanceof StorageError ? e : new StorageError('The browser couldn’t read your saved work.', 'unreadable', e);
    }
  }

  private async write(stores: string[], work: (store: (name: string) => { put: (v: unknown, k?: string) => unknown; delete: (k: string | IDBKeyRange) => unknown; clear: () => unknown }) => void) {
    try {
      await this.run(async (db) => {
        const tx = db.transaction(stores, 'readwrite', DURABLE);
        // Request failures surface through tx.done; swallowing them here only avoids duplicate reports.
        const quiet = (p: unknown) => { void Promise.resolve(p).catch(() => {}); };
        const done = tx.done;
        done.catch(() => {});
        try {
          work((name) => {
            const s = tx.objectStore(name);
            return { put: (v, k) => quiet(k === undefined ? s.put(v) : s.put(v, k)), delete: (k) => quiet(s.delete(k)), clear: () => quiet(s.clear()) };
          });
        } catch (e) {
          // A value the browser can't store throws straight away. Nothing from this change set may remain.
          try { tx.abort(); } catch { /* Already aborted. */ }
          throw e;
        }
        try { await done; } catch (e) { throw tx.error ?? e; }
      });
    } catch (e) {
      throw toStorageError(e);
    }
  }

  async commit(ops: Op[]) {
    if (!ops.length) return;
    // Read files before opening the transaction, which closes itself if it has to wait.
    const files = new Map<ID, StoredFile | SplitFile>();
    if (ops.some((o) => o.op === 'putBlob' && o.blob.size > PART)) return whileStoring(() => this.commitWithParts(ops, files));
    for (const o of ops) if (o.op === 'putBlob') files.set(o.id, await pack(o.blob));
    return this.apply(ops, files);
  }

  private async commitWithParts(ops: Op[], files: Map<ID, StoredFile | SplitFile>) {
    const split: ID[] = [];
    try {
      for (const o of ops) {
        if (o.op !== 'putBlob') continue;
        if (o.blob.size <= PART) { files.set(o.id, await pack(o.blob)); continue; }
        const parts = Math.ceil(o.blob.size / PART);
        split.push(o.id);
        for (let n = 0; n < parts; n++) {
          const data = await o.blob.slice(n * PART, (n + 1) * PART).arrayBuffer();
          await this.write(['blobs'], (store) => { store('blobs').put(data, partKey(o.id, n)); });
        }
        files.set(o.id, { type: o.blob.type, size: o.blob.size, parts });
      }
      await this.apply(ops, files);
    } catch (e) {
      await this.write(['blobs'], (store) => { for (const id of split) store('blobs').delete(partsOf(id)); }).catch(() => {});
      throw e;
    }
  }

  private async apply(ops: Op[], files: Map<ID, StoredFile | SplitFile>) {
    const stores = new Set<string>(['meta']);
    for (const o of ops) stores.add('table' in o ? o.table : 'blobs');
    await this.write([...stores], (store) => {
      for (const o of ops) {
        if (o.op === 'put') store(o.table).put(o.value);
        else if (o.op === 'purge') store(o.table).delete(o.id);
        else if (o.op === 'putBlob') store('blobs').put(files.get(o.id), o.id);
        else { store('blobs').delete(o.id); store('blobs').delete(partsOf(o.id)); }
      }
      store('meta').put(DATA_VERSION, 'dataVersion');
    });
  }

  read(refs: { table: TableName; id: ID }[]) {
    return this.run((db) => Promise.all(refs.map((r) => db.get(r.table, r.id) as Promise<unknown>)));
  }

  async getBlob(id: ID) {
    const file = (await this.run((db) => db.get('blobs', id))) as StoredFile | SplitFile | undefined;
    if (!file) return null;
    if ('data' in file) return new Blob([file.data], { type: file.type });
    const parts: Blob[] = [];
    for (let n = 0; n < file.parts; n++) {
      const data = (await this.run((db) => db.get('blobs', partKey(id, n)))) as ArrayBuffer | undefined;
      if (!data) return null;
      parts.push(new Blob([data]));
    }
    const blob = new Blob(parts, { type: file.type });
    return blob.size === file.size ? blob : null;
  }

  async blobIds() {
    return (await this.keys()).filter((k) => !k.includes('/'));
  }
  private async keys() { return (await this.run((db) => db.getAllKeys('blobs'))) as string[]; }

  /** Clears pieces of files whose upload was cut off. Skipped while any tab is storing a file. */
  async tidy() {
    if (!globalThis.navigator?.locks) return;
    await navigator.locks.request(LOCK, { ifAvailable: true }, async (lock) => {
      if (!lock) return;
      const keys = new Set(await this.keys());
      const loose = [...keys].filter((k) => k.includes('/') && !keys.has(k.slice(0, k.lastIndexOf('/'))));
      if (loose.length) await this.write(['blobs'], (store) => { for (const k of loose) store('blobs').delete(k); });
    });
  }

  async replaceAll(snapshot: Snapshot, blobs: Map<ID, Blob>) {
    const before = new Set(await this.blobIds());
    const staged: ID[] = [];
    try {
      for (const [id, blob] of blobs) {
        if (before.has(id)) continue;
        staged.push(id);
        await this.commit([{ op: 'putBlob', id, blob }]);
      }
      await this.write([...TABLES, 'blobs', 'meta'], (store) => {
        for (const t of TABLES) {
          store(t).clear();
          for (const row of snapshot[t]) store(t).put(row);
        }
        for (const id of before) if (!blobs.has(id)) { store('blobs').delete(id); store('blobs').delete(partsOf(id)); }
        store('meta').put(DATA_VERSION, 'dataVersion');
      });
    } catch (e) {
      await this.commit(staged.map((id) => ({ op: 'purgeBlob', id }) as Op)).catch(() => {});
      throw toStorageError(e);
    }
  }

  close() {
    this.db?.close();
    this.db = null;
  }
}
