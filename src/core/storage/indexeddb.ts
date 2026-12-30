import { openDB, type IDBPDatabase } from 'idb';
import { DATA_VERSION, emptySnapshot } from '../schema';
import { TABLES, type ID, type Op, type Snapshot } from '../types';
import { StorageError, toStorageError, type StorageAdapter } from './adapter';

const SCHEMA_VERSION = 1;

/**
 * File contents are stored as plain buffers. Safari refuses Blob values in
 * IndexedDB in some modes, private windows among them, and buffers work everywhere.
 */
interface StoredFile { type: string; data: ArrayBuffer }
const pack = async (blob: Blob): Promise<StoredFile> => ({ type: blob.type, data: await blob.arrayBuffer() });

export class IndexedDbAdapter implements StorageAdapter {
  readonly kind = 'indexeddb' as const;
  private db: IDBPDatabase | null = null;

  constructor(private readonly name = 'studyhub') {}

  async open() {
    this.db = await openDB(this.name, SCHEMA_VERSION, {
      upgrade(db, from) {
        // Structural migrations go here, one guarded block per version.
        if (from < 1) {
          for (const table of TABLES) db.createObjectStore(table, { keyPath: 'id' });
          db.createObjectStore('blobs');
          db.createObjectStore('meta');
        }
      },
      blocking: (_from, _to, event) => (event.target as IDBDatabase).close(),
    });
  }

  private get conn() {
    if (!this.db) throw new StorageError('Storage is not open yet.', 'blocked');
    return this.db;
  }

  async loadAll() {
    const tx = this.conn.transaction([...TABLES, 'meta']);
    const snapshot = emptySnapshot();
    const [version] = await Promise.all([
      tx.objectStore('meta').get('dataVersion') as Promise<number | undefined>,
      ...TABLES.map(async (t) => {
        (snapshot[t] as unknown[]) = await tx.objectStore(t).getAll();
      }),
    ]);
    await tx.done;
    return { snapshot, version: version ?? DATA_VERSION };
  }

  async commit(ops: Op[]) {
    if (!ops.length) return;
    // Read files before opening the transaction, which closes itself if it has to wait.
    const files = new Map<ID, StoredFile>();
    for (const o of ops) if (o.op === 'putBlob') files.set(o.id, await pack(o.blob));
    const stores = new Set<string>(['meta']);
    for (const o of ops) stores.add('table' in o ? o.table : 'blobs');
    const tx = this.conn.transaction([...stores], 'readwrite');
    try {
      for (const o of ops) {
        if (o.op === 'put') void tx.objectStore(o.table).put(o.value);
        else if (o.op === 'purge') void tx.objectStore(o.table).delete(o.id);
        else if (o.op === 'putBlob') void tx.objectStore('blobs').put(files.get(o.id), o.id);
        else void tx.objectStore('blobs').delete(o.id);
      }
      void tx.objectStore('meta').put(DATA_VERSION, 'dataVersion');
      await tx.done;
    } catch (e) {
      throw toStorageError(tx.error ?? e);
    }
  }

  async getBlob(id: ID) {
    const file = (await this.conn.get('blobs', id)) as StoredFile | undefined;
    return file ? new Blob([file.data], { type: file.type }) : null;
  }

  async blobIds() {
    return (await this.conn.getAllKeys('blobs')) as ID[];
  }

  async replaceAll(snapshot: Snapshot, blobs: Map<ID, Blob>) {
    const packed = new Map<ID, StoredFile>();
    for (const [id, blob] of blobs) packed.set(id, await pack(blob));
    const tx = this.conn.transaction([...TABLES, 'blobs', 'meta'], 'readwrite');
    try {
      for (const t of TABLES) {
        const store = tx.objectStore(t);
        void store.clear();
        for (const row of snapshot[t]) void store.put(row);
      }
      const files = tx.objectStore('blobs');
      void files.clear();
      for (const [id, file] of packed) void files.put(file, id);
      void tx.objectStore('meta').put(DATA_VERSION, 'dataVersion');
      await tx.done;
    } catch (e) {
      throw toStorageError(tx.error ?? e);
    }
  }

  close() {
    this.db?.close();
    this.db = null;
  }
}
