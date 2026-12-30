import { DATA_VERSION, emptySnapshot } from '../schema';
import { TABLES, type ID, type Op, type Snapshot } from '../types';
import type { StorageAdapter } from './adapter';

/** Used by tests, and as a clearly announced fallback when the browser blocks IndexedDB. */
export class MemoryAdapter implements StorageAdapter {
  readonly kind = 'memory' as const;
  private rows = new Map<string, Map<ID, unknown>>(TABLES.map((t) => [t, new Map()]));
  private blobs = new Map<ID, Blob>();
  failNext: Error | null = null;

  async open() {}
  async loadAll() {
    const snapshot = emptySnapshot();
    for (const t of TABLES) (snapshot[t] as unknown[]) = [...this.rows.get(t)!.values()];
    return { snapshot, version: DATA_VERSION };
  }
  async commit(ops: Op[]) {
    if (this.failNext) {
      const e = this.failNext;
      this.failNext = null;
      throw e;
    }
    for (const o of ops) {
      if (o.op === 'put') this.rows.get(o.table)!.set(o.value.id, o.value);
      else if (o.op === 'purge') this.rows.get(o.table)!.delete(o.id);
      else if (o.op === 'putBlob') this.blobs.set(o.id, o.blob);
      else this.blobs.delete(o.id);
    }
  }
  async getBlob(id: ID) { return this.blobs.get(id) ?? null; }
  async blobIds() { return [...this.blobs.keys()]; }
  async replaceAll(snapshot: Snapshot, blobs: Map<ID, Blob>) {
    for (const t of TABLES) this.rows.set(t, new Map(snapshot[t].map((r) => [r.id, r])));
    this.blobs = new Map(blobs);
  }
  close() {}
}
