import { create } from 'zustand';
import { emptySnapshot, migrate, normalizeSnapshot, starterSnapshot } from './schema';
import { toStorageError, type StorageAdapter, type StorageError } from './storage/adapter';
import { TABLES, type ID, type Op, type Snapshot, type TableName, type Tables } from './types';

/**
 * In-memory source of truth for every app. Writes are optimistic: they show up
 * everywhere immediately, then persist, and roll back if the browser refuses them.
 */
export type RecordMap<K extends TableName> = Readonly<Record<ID, Tables[K]>>;
type Maps = { [K in TableName]: RecordMap<K> };

interface DataState extends Maps {
  status: 'loading' | 'ready' | 'failed';
  storage: 'indexeddb' | 'memory';
  /** Number of change sets still being written. Drives the "Saving" indicators. */
  pending: number;
}

const toMaps = (s: Snapshot): Maps =>
  Object.fromEntries(TABLES.map((t) => [t, Object.fromEntries(s[t].map((r) => [r.id, r]))])) as unknown as Maps;

export const useData = create<DataState>()(() => ({
  ...toMaps(emptySnapshot()), status: 'loading', storage: 'indexeddb', pending: 0,
}));

let adapter: StorageAdapter;
let channel: BroadcastChannel | null = null;
let queue: Promise<unknown> = Promise.resolve();
let onError: (e: StorageError) => void = () => {};
export const onStorageError = (fn: typeof onError) => { onError = fn; };
export const getAdapter = () => adapter;

const applyOps = (ops: Op[]) => {
  const next: Partial<Record<TableName, Record<ID, unknown>>> = {};
  const state = useData.getState();
  const table = (t: TableName) => (next[t] ??= { ...state[t] });
  for (const o of ops) {
    if (o.op === 'put') table(o.table)[o.value.id] = o.value;
    else if (o.op === 'purge') delete table(o.table)[o.id];
  }
  useData.setState(next as Partial<DataState>);
};

export async function initStore(a: StorageAdapter) {
  adapter = a;
  await a.open();
  const loaded = await a.loadAll();
  const { snapshot } = normalizeSnapshot(migrate(loaded.snapshot, loaded.version));
  if (!snapshot.itemTypes.length) {
    const starter = starterSnapshot();
    for (const t of TABLES) if (!snapshot[t].length) (snapshot[t] as unknown[]) = starter[t];
    await a.commit(TABLES.flatMap((t) => starter[t].map((value) => ({ op: 'put', table: t, value }) as Op)));
  }
  useData.setState({ ...toMaps(snapshot), status: 'ready', storage: a.kind });

  channel?.close();
  channel = null;
  if (a.kind === 'indexeddb' && typeof BroadcastChannel !== 'undefined' && typeof window !== 'undefined') {
    // Other open tabs receive the same change sets, so they never show stale data.
    channel = new BroadcastChannel('studyhub');
    channel.onmessage = (e: MessageEvent<{ type: 'ops'; ops: Op[] } | { type: 'reload' }>) => {
      if (e.data.type === 'ops') applyOps(e.data.ops);
      else window.location.reload();
    };
  }
}

export function commit(ops: Op[]): Promise<void> {
  if (!ops.length) return Promise.resolve();
  const before = useData.getState();
  const undo = new Map<string, { table: TableName; id: ID; prev: unknown; wrote: unknown }>();
  for (const o of ops) {
    if (o.op !== 'put' && o.op !== 'purge') continue;
    const id = o.op === 'put' ? o.value.id : o.id;
    const key = `${o.table}/${id}`;
    undo.set(key, { table: o.table, id, prev: undo.get(key)?.prev ?? before[o.table][id], wrote: o.op === 'put' ? o.value : undefined });
  }
  applyOps(ops);
  useData.setState((s) => ({ pending: s.pending + 1 }));

  const write = queue.then(async () => {
    try {
      await adapter.commit(ops);
      channel?.postMessage({ type: 'ops', ops: ops.filter((o) => 'table' in o) });
    } catch (e) {
      const state = useData.getState();
      // Only undo values nobody has changed since.
      applyOps([...undo.values()].filter((u) => state[u.table][u.id] === u.wrote).map((u) =>
        (u.prev ? { op: 'put', table: u.table, value: u.prev } : { op: 'purge', table: u.table, id: u.id }) as Op));
      const err = toStorageError(e);
      onError(err);
      throw err;
    } finally {
      useData.setState((s) => ({ pending: s.pending - 1 }));
    }
  });
  queue = write.catch(() => {});
  // Failures are already reported and rolled back; callers only need to await when they care.
  write.catch(() => {});
  return write;
}

/** Waits for every queued write, e.g. before an export. */
export const flush = () => queue.then(() => {});

export async function replaceEverything(snapshot: Snapshot, blobs: Map<ID, Blob>) {
  await flush();
  await adapter.replaceAll(snapshot, blobs);
  useData.setState(toMaps(snapshot));
  channel?.postMessage({ type: 'reload' });
}

export const currentSnapshot = (): Snapshot => {
  const s = useData.getState();
  return Object.fromEntries(TABLES.map((t) => [t, Object.values(s[t])])) as unknown as Snapshot;
};

/* ── Reading ───────────────────────────────────────────────────────────── */

const aliveCache = new WeakMap<object, unknown[]>();
/** Records that are not in Recently deleted. Stable reference until the table changes. */
export const alive = <T extends { deletedAt: number | null }>(map: Readonly<Record<ID, T>>): T[] => {
  let list = aliveCache.get(map) as T[] | undefined;
  if (!list) aliveCache.set(map, (list = Object.values(map).filter((r) => r.deletedAt === null)));
  return list;
};
const orderCache = new WeakMap<object, unknown[]>();
const ordered = <T extends { deletedAt: number | null; order: number }>(map: Readonly<Record<ID, T>>): T[] => {
  let list = orderCache.get(map) as T[] | undefined;
  if (!list) orderCache.set(map, (list = [...alive(map)].sort((a, b) => a.order - b.order)));
  return list;
};

export const useItems = () => useData((s) => alive(s.items));
export const useNotes = () => useData((s) => alive(s.notes));
export const useResources = () => useData((s) => alive(s.resources));
export const useFolders = () => useData((s) => alive(s.folders));
export const useSessions = () => useData((s) => alive(s.sessions));
export const useSubjects = () => useData((s) => ordered(s.subjects));
export const useTypes = () => useData((s) => ordered(s.itemTypes));
export const useCategories = () => useData((s) => ordered(s.categories));
export const useRecord = <K extends TableName>(table: K, id: ID | null | undefined): Tables[K] | undefined =>
  useData((s) => {
    const r = id ? (s[table][id] as Tables[K] | undefined) : undefined;
    return r && r.deletedAt === null ? r : undefined;
  });
export const get = <K extends TableName>(table: K, id: ID | null | undefined): Tables[K] | undefined => {
  const r = id ? (useData.getState()[table][id] as Tables[K] | undefined) : undefined;
  return r && r.deletedAt === null ? r : undefined;
};
export const list = <K extends TableName>(table: K): Tables[K][] =>
  alive(useData.getState()[table] as RecordMap<K> as Readonly<Record<ID, Tables[K]>>);
