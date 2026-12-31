import { create } from 'zustand';
import { SPACE } from './env';
import { DATA_VERSION, emptySnapshot, migrate, normalizeSnapshot, repairReferences, starterSnapshot } from './schema';
import { StorageError, toStorageError, type StorageAdapter } from './storage/adapter';
import { TABLES, type ID, type Op, type Snapshot, type TableName, type Tables } from './types';

/**
 * In-memory source of truth for every app. Writes are optimistic: they show up
 * everywhere immediately, then persist, and roll back if the browser refuses them.
 */
export type RecordMap<K extends TableName> = Readonly<Record<ID, Tables[K]>>;
type Maps = { [K in TableName]: RecordMap<K> };

const toMaps = (s: Snapshot): Maps =>
  Object.fromEntries(TABLES.map((t) => [t, Object.fromEntries(s[t].map((r) => [r.id, r]))])) as unknown as Maps;

export const useData = create<Maps>()(() => toMaps(emptySnapshot()));

/** How storage itself is doing. Apart from the records, so a save never re-renders every app. */
export interface StorageState {
  status: 'loading' | 'ready' | 'failed';
  /** 'memory' means nothing survives closing the tab, and the interface must keep saying so. */
  kind: 'indexeddb' | 'memory';
  /** Change sets still on their way to disk. */
  pending: number;
  problem: StorageError | null;
  /** Records on disk that could not be read. They are left where they are. */
  damaged: number;
}
export const useStorage = create<StorageState>()(() => ({ status: 'loading', kind: 'indexeddb', pending: 0, problem: null, damaged: 0 }));

let adapter: StorageAdapter;
let channel: BroadcastChannel | null = null;
let onError: (e: StorageError) => void = () => {};
export const onStorageError = (fn: typeof onError) => { onError = fn; };
export const getAdapter = () => adapter;

type Ref = { table: TableName; id: ID };
const keyOf = (r: Ref) => `${r.table}/${r.id}`;
const refOf = (o: Op): Ref | null => (o.op === 'put' ? { table: o.table, id: o.value.id } : o.op === 'purge' ? { table: o.table, id: o.id } : null);
const valueOf = (o: Op) => (o.op === 'put' ? o.value : undefined);
const current = (r: Ref): unknown => useData.getState()[r.table][r.id];

const applyOps = (ops: Op[]) => {
  const next: Partial<Record<TableName, Record<ID, unknown>>> = {};
  const state = useData.getState();
  const table = (t: TableName) => (next[t] ??= { ...state[t] });
  for (const o of ops) {
    if (o.op === 'put') table(o.table)[o.value.id] = o.value;
    else if (o.op === 'purge') delete table(o.table)[o.id];
  }
  if (Object.keys(next).length) useData.setState(next as Partial<Maps>);
};
const applyValues = (list: { ref: Ref; value: unknown }[]) =>
  applyOps(list.map(({ ref, value }) => (value ? { op: 'put', table: ref.table, value } : { op: 'purge', ...ref }) as Op));

/* ── Writing ───────────────────────────────────────────────────────────────
   One queue, in order. While a record has writes in flight, `durable` remembers
   what is really on disk, which is the only safe thing to roll back to. */

interface Job { ops: Op[]; keys: Set<string>; quiet: boolean; settle: { ok: () => void; fail: (e: StorageError) => void }[] }
const jobs: Job[] = [];
const durable = new Map<string, { ref: Ref; value: unknown; contested: boolean }>();
let running = false;
let idle: (() => void)[] = [];
const count = () => useStorage.setState({ pending: jobs.length });

async function pump() {
  if (running) return;
  running = true;
  while (jobs.length) {
    const job = jobs[0];
    let error: StorageError | null = null;
    try { await adapter.commit(job.ops); } catch (e) { error = toStorageError(e); }
    jobs.shift();
    if (error) {
      // A later change built on this one: send both together, so neither is saved without the other.
      const next = jobs.find((j) => [...job.keys].some((k) => j.keys.has(k)));
      if (next) {
        next.ops = [...job.ops, ...next.ops];
        next.keys = new Set([...job.keys, ...next.keys]);
        next.settle.unshift(...job.settle);
        next.quiet &&= job.quiet;
        count();
        continue;
      }
      applyValues([...job.keys].flatMap((k) => { const d = durable.get(k); durable.delete(k); return d ? [d] : []; }));
      count();
      if (!job.quiet) onError(error);
      for (const s of job.settle) s.fail(error);
    } else {
      const contested: Ref[] = [];
      for (const o of job.ops) { const r = refOf(o); const d = r && durable.get(keyOf(r)); if (d) d.value = valueOf(o); }
      for (const k of job.keys) if (!jobs.some((j) => j.keys.has(k))) { const d = durable.get(k); if (d?.contested) contested.push(d.ref); durable.delete(k); }
      channel?.postMessage({ type: 'ops', ops: job.ops.filter((o) => 'table' in o) });
      if (contested.length) await reread(contested);
      count();
      for (const s of job.settle) s.ok();
    }
  }
  running = false;
  const waiting = idle;
  idle = [];
  for (const w of waiting) w();
}

/** Two tabs changed the same record at once. Whatever reached the disk last is the answer for both. */
async function reread(refs: Ref[]) {
  try {
    const values = await adapter.read(refs);
    applyValues(refs.map((ref, i) => ({ ref, value: values[i] })).filter(({ ref }) => !durable.has(keyOf(ref))));
  } catch { /* The next load reads from disk anyway. */ }
}
const receive = (ops: Op[]) => applyOps(ops.filter((o) => {
  const ref = refOf(o);
  const mine = ref && durable.get(keyOf(ref));
  if (!mine) return !!ref;
  mine.value = valueOf(o);
  mine.contested = true;
  return false;
}));

/** Applies a change set now and saves it. Rejects, after undoing it, if it could not be saved. */
export function commit(ops: Op[], { quiet = false } = {}): Promise<void> {
  if (!ops.length) return Promise.resolve();
  const refs = ops.flatMap((o) => refOf(o) ?? []);
  for (const ref of refs) if (!durable.has(keyOf(ref))) durable.set(keyOf(ref), { ref, value: current(ref), contested: false });
  applyOps(ops);
  const saved = new Promise<void>((ok, fail) => jobs.push({ ops, keys: new Set(refs.map(keyOf)), quiet, settle: [{ ok, fail }] }));
  // Failures are already reported and rolled back; callers only need to await when they care.
  saved.catch(() => {});
  count();
  void pump();
  return saved;
}

/** Waits for every queued write, whether or not it succeeds. */
export const flush = () => (jobs.length || running ? new Promise<void>((r) => idle.push(r)) : Promise.resolve());

/** Editors that hold unsaved typing register here, so nothing is left behind by an export, import or update. */
const savers = new Set<() => Promise<void>>();
export const registerSaver = (save: () => Promise<void>) => { savers.add(save); return () => { savers.delete(save); }; };
export const saveAll = async () => { await Promise.all([...savers].map((s) => s().catch(() => {}))); await flush(); };

/* ── Loading and replacing ─────────────────────────────────────────────── */

const puts = (s: Snapshot, tables: readonly TableName[] = TABLES) => tables.flatMap((t) => s[t].map((value) => ({ op: 'put', table: t, value }) as Op));

export async function initStore(a: StorageAdapter) {
  await a.open();
  const loaded = await a.loadAll();
  // Reading newer data with older rules would quietly strip whatever they don't know about.
  if (loaded.version > DATA_VERSION) throw new StorageError('This data was saved by a newer version of StudyHub.', 'newer');
  const { snapshot, dropped } = normalizeSnapshot(migrate(loaded.snapshot, loaded.version));
  const empty = TABLES.every((t) => !snapshot[t].length);
  if (!empty && loaded.version < DATA_VERSION) await a.commit(puts(snapshot));
  if (!snapshot.itemTypes.length) {
    const starter = starterSnapshot();
    const missing = TABLES.filter((t) => !snapshot[t].length && starter[t].length && (empty || t === 'itemTypes'));
    for (const t of missing) (snapshot[t] as unknown[]) = starter[t];
    await a.commit(puts(starter, missing));
  }
  adapter = a;
  jobs.length = 0;
  durable.clear();
  useData.setState(toMaps(repairReferences(snapshot)));
  useStorage.setState({ status: 'ready', kind: a.kind, pending: 0, problem: null, damaged: dropped });

  channel?.close();
  channel = null;
  if (a.kind === 'indexeddb' && typeof BroadcastChannel !== 'undefined' && typeof window !== 'undefined') {
    // Other open tabs receive the same change sets, so they never show stale data.
    channel = new BroadcastChannel(SPACE);
    channel.onmessage = (e: MessageEvent<{ type: 'ops'; ops: Op[] } | { type: 'reload' }>) => {
      if (e.data.type === 'ops') return receive(e.data.ops);
      window.dispatchEvent(new Event('studyhub:replaced'));
      window.location.reload();
    };
  }
}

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
const liveMaps = new WeakMap<object, object>();
/** Subjects by id, without deleted ones, so their name and color never linger on what they left behind. */
export const liveSubjects = (s: Maps): Maps['subjects'] => {
  let m = liveMaps.get(s.subjects) as Maps['subjects'] | undefined;
  if (!m) liveMaps.set(s.subjects, (m = Object.fromEntries(alive(s.subjects).map((r) => [r.id, r]))));
  return m;
};
export const useSubjectMap = () => useData(liveSubjects);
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
