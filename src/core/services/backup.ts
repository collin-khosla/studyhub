import { parsePreferences, type Preferences } from '../preferences';
import { cleanDoc, DATA_VERSION, emptySnapshot, migrate, normalizeSnapshot, repairReferences, starterSnapshot } from '../schema';
import type { StorageAdapter } from '../storage/adapter';
import { commit, currentSnapshot, flush } from '../store';
import { TABLES, type BaseRecord, type ID, type Op, type Snapshot } from '../types';
import { readZip, unpack, writeZip, ZipError } from './zip';

/**
 * A backup is an ordinary .zip: readable JSON plus the original files. People can
 * open it without StudyHub, which is the point of owning your data.
 */
const FORMAT = 1;
const JSON_LIMIT = 512 * 1024 * 1024;
interface Manifest { app: 'studyhub'; format: number; dataVersion: number; exportedAt: string; counts: Record<string, number>; files?: number }

export class BackupError extends Error {}

export interface Backup {
  exportedAt: string;
  snapshot: Snapshot;
  prefs: Preferences;
  blobs: Map<ID, Blob>;
  /** What the file says about itself. */
  about: { format: number; dataVersion: number; size: number; files: number };
  /** Records that were damaged and left out. */
  dropped: number;
  /** Files listed in the backup but missing from it. */
  missingFiles: number;
  /** Files whose contents no longer match their checksum. They are left out rather than restored broken. */
  damagedFiles: number;
}

const withoutPin = (p: Preferences): Preferences => ({
  ...p, entrance: { ...p.entrance, pin: null, mode: p.entrance.mode === 'pin' ? 'button' : p.entrance.mode },
});

/** Returns the file, and how many attachments had already lost their contents and so could not be included. */
export async function createBackup(snapshot: Snapshot, prefs: Preferences, adapter: Pick<StorageAdapter, 'getBlob'>): Promise<{ file: Blob; missing: number }> {
  let missing = 0;
  let files = 0;
  const text = (name: string, data: unknown) => ({ name, data: new Blob([JSON.stringify(data, null, 1)]), compress: true });
  async function* entries() {
    for (const r of snapshot.resources) {
      const data = r.blobId ? await adapter.getBlob(r.blobId) : null;
      // PDFs and images are already compressed, so files are stored as they are.
      if (data) { files++; yield { name: `files/${r.blobId}`, data }; } else if (r.blobId) missing++;
    }
    const manifest: Manifest = {
      app: 'studyhub', format: FORMAT, dataVersion: DATA_VERSION, exportedAt: new Date().toISOString(),
      counts: Object.fromEntries(TABLES.map((t) => [t, snapshot[t].length])), files,
    };
    yield text('data.json', snapshot);
    yield text('preferences.json', withoutPin(prefs));
    yield text('manifest.json', manifest);
  }
  try {
    const file = await writeZip(entries());
    // Read it back before calling it a backup.
    const index = await readZip(file);
    if (index.size !== files + 3) throw new BackupError('The backup came out incomplete. Try again.');
    await unpack(file, index.get('data.json')!);
    return { file, missing };
  } catch (e) {
    if (e instanceof ZipError && e.message === 'too large') throw new BackupError('A backup can hold up to 4 GB, and yours is larger. Remove a few of the biggest files, then try again.');
    throw e;
  }
}

export async function readBackup(file: Blob): Promise<Backup> {
  const index = await readZip(file).catch(() => { throw new BackupError('This file isn’t a StudyHub backup, or it is damaged. Choose the .zip file StudyHub exported.'); });
  const json = async (name: string): Promise<unknown> => {
    const entry = index.get(name);
    if (!entry) throw new BackupError(`This backup is incomplete: ${name} is missing.`);
    try { return JSON.parse(await (await unpack(file, entry, { limit: JSON_LIMIT })).text()); } catch { throw new BackupError(`This backup is damaged: ${name} can’t be read.`); }
  };
  if (!index.has('manifest.json')) throw new BackupError('This .zip file wasn’t made by StudyHub.');
  const manifest = (await json('manifest.json')) as Partial<Manifest> | null;
  if (manifest?.app !== 'studyhub') throw new BackupError('This .zip file wasn’t made by StudyHub.');
  if ((manifest.format ?? 0) > FORMAT || (manifest.dataVersion ?? 0) > DATA_VERSION)
    throw new BackupError('This backup was made by a newer version of StudyHub. Update StudyHub, then import it again.');

  const normal = normalizeSnapshot(migrate(await json('data.json'), manifest.dataVersion ?? 1));
  const types = normal.snapshot.itemTypes.length ? normal.snapshot.itemTypes : starterSnapshot().itemTypes;
  const clean = <T extends { content: Snapshot['notes'][number]['content'] }>(rows: T[]) => rows.map((n) => ({ ...n, content: cleanDoc(n.content) }));
  const snapshot = repairReferences({ ...normal.snapshot, itemTypes: types, notes: clean(normal.snapshot.notes), revisions: clean(normal.snapshot.revisions) });
  const blobs = new Map<ID, Blob>();
  let missingFiles = 0, damagedFiles = 0;
  for (const r of snapshot.resources) {
    if (!r.blobId || blobs.has(r.blobId)) continue;
    const entry = index.get(`files/${r.blobId}`);
    if (!entry) { missingFiles++; continue; }
    try { blobs.set(r.blobId, await unpack(file, entry, { type: r.mime })); } catch { damagedFiles++; }
  }
  const prefs = index.has('preferences.json') ? await json('preferences.json').catch(() => null) : null;
  return {
    exportedAt: Number.isNaN(Date.parse(manifest.exportedAt ?? '')) ? '' : manifest.exportedAt!,
    about: { format: manifest.format ?? 1, dataVersion: manifest.dataVersion ?? 1, size: file.size, files: blobs.size },
    snapshot, prefs: withoutPin(parsePreferences(prefs)), blobs, dropped: normal.dropped, missingFiles, damagedFiles,
  };
}

/** What combining would do, worked out before anything changes. */
export interface Comparison { added: number; updated: number; kept: number; same: number; deleted: number }
export function compareBackup(current: Snapshot, incoming: Snapshot): Comparison {
  const out: Comparison = { added: 0, updated: 0, kept: 0, same: 0, deleted: 0 };
  for (const t of TABLES) {
    if (t === 'revisions') continue;
    const mine = new Map<ID, BaseRecord>(current[t].map((r) => [r.id, r]));
    for (const r of incoming[t] as BaseRecord[]) {
      const m = mine.get(r.id);
      if (!m) { if (r.deletedAt === null) out.added++; }
      else if (r.updatedAt > m.updatedAt) out.updated++;
      else if (r.updatedAt === m.updatedAt) out.same++;
      else if (m.deletedAt !== null && r.deletedAt === null) out.deleted++;
      else out.kept++;
    }
  }
  return out;
}

const combine = (current: Snapshot, incoming: Snapshot): Snapshot => {
  const snapshot = emptySnapshot();
  for (const t of TABLES) {
    const rows = new Map<ID, BaseRecord>(current[t].map((r) => [r.id, r]));
    for (const r of incoming[t] as BaseRecord[]) {
      const mine = rows.get(r.id);
      if (!mine || r.updatedAt > mine.updatedAt) rows.set(r.id, r);
    }
    (snapshot[t] as unknown[]) = [...rows.values()];
  }
  return repairReferences(snapshot);
};

/**
 * Adds a dataset to the current one, record by record. The most recently edited copy wins.
 * Files go in first and the records in one step at the end, so stopping halfway changes nothing.
 */
export async function mergeBackup(incoming: Pick<Backup, 'snapshot' | 'blobs'>, adapter: StorageAdapter): Promise<void> {
  await flush();
  const current = currentSnapshot();
  const merged = combine(current, incoming.snapshot);
  const here = new Set(await adapter.blobIds());
  const staged: ID[] = [];
  try {
    for (const [id, blob] of incoming.blobs) {
      if (here.has(id)) continue;
      staged.push(id);
      await adapter.commit([{ op: 'putBlob', id, blob }]);
    }
    const ops: Op[] = [];
    for (const t of TABLES) {
      const before = new Map<ID, string>(current[t].map((r) => [r.id, JSON.stringify(r)]));
      for (const value of merged[t]) if (before.get(value.id) !== JSON.stringify(value)) ops.push({ op: 'put', table: t, value } as Op);
    }
    await commit(ops, { quiet: true });
  } catch (e) {
    await adapter.commit(staged.map((id) => ({ op: 'purgeBlob', id }))).catch(() => {});
    throw e;
  }
}
