import { strFromU8, strToU8, unzip, zip, type AsyncZippable } from 'fflate';
import { parsePreferences, type Preferences } from '../preferences';
import { DATA_VERSION, emptySnapshot, migrate, normalizeSnapshot, starterSnapshot } from '../schema';
import type { StorageAdapter } from '../storage/adapter';
import { TABLES, type ID, type Snapshot } from '../types';

/**
 * A backup is an ordinary .zip: readable JSON plus the original files. People can
 * open it without StudyHub, which is the point of owning your data.
 */
const FORMAT = 1;
interface Manifest { app: 'studyhub'; format: number; dataVersion: number; exportedAt: string; counts: Record<string, number> }

export class BackupError extends Error {}

export interface Backup {
  exportedAt: string;
  snapshot: Snapshot;
  prefs: Preferences;
  blobs: Map<ID, Blob>;
  /** Records that were damaged and left out. */
  dropped: number;
  /** Files listed in the backup but missing from it. */
  missingFiles: number;
}

const withoutPin = (p: Preferences): Preferences => ({
  ...p, entrance: { ...p.entrance, pin: null, mode: p.entrance.mode === 'pin' ? 'button' : p.entrance.mode },
});

export async function createBackup(snapshot: Snapshot, prefs: Preferences, adapter: Pick<StorageAdapter, 'getBlob'>): Promise<Blob> {
  const files: AsyncZippable = {};
  for (const r of snapshot.resources) {
    const blob = r.blobId ? await adapter.getBlob(r.blobId) : null;
    // Level 0: PDFs and images are already compressed, so storing them is much faster.
    if (blob) files[`files/${r.blobId}`] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }];
  }
  const manifest: Manifest = {
    app: 'studyhub', format: FORMAT, dataVersion: DATA_VERSION, exportedAt: new Date().toISOString(),
    counts: Object.fromEntries(TABLES.map((t) => [t, snapshot[t].length])),
  };
  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));
  files['data.json'] = strToU8(JSON.stringify(snapshot, null, 1));
  files['preferences.json'] = strToU8(JSON.stringify(withoutPin(prefs), null, 2));
  const bytes = await new Promise<Uint8Array>((resolve, reject) => zip(files, { level: 6 }, (e, d) => (e ? reject(e) : resolve(d))));
  return new Blob([bytes as BlobPart], { type: 'application/zip' });
}

export async function readBackup(file: Blob): Promise<Backup> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const files = await new Promise<Record<string, Uint8Array>>((resolve, reject) =>
    unzip(bytes, (e, d) => (e ? reject(new BackupError('This file isn’t a StudyHub backup, or it is damaged. Choose the .zip file StudyHub exported.')) : resolve(d))));
  const json = (name: string): unknown => {
    if (!files[name]) throw new BackupError(`This backup is incomplete: ${name} is missing.`);
    try { return JSON.parse(strFromU8(files[name])); } catch { throw new BackupError(`This backup is damaged: ${name} can’t be read.`); }
  };
  const manifest = json('manifest.json') as Partial<Manifest> | null;
  if (manifest?.app !== 'studyhub') throw new BackupError('This .zip file wasn’t made by StudyHub.');
  if ((manifest.format ?? 0) > FORMAT || (manifest.dataVersion ?? 0) > DATA_VERSION)
    throw new BackupError('This backup was made by a newer version of StudyHub. Update StudyHub, then import it again.');

  const { snapshot, dropped } = normalizeSnapshot(migrate(json('data.json'), manifest.dataVersion ?? 1));
  if (!snapshot.itemTypes.length) snapshot.itemTypes = starterSnapshot().itemTypes;
  const blobs = new Map<ID, Blob>();
  let missingFiles = 0;
  for (const r of snapshot.resources) {
    if (!r.blobId) continue;
    const data = files[`files/${r.blobId}`];
    if (data) blobs.set(r.blobId, new Blob([data as BlobPart], { type: r.mime }));
    else missingFiles++;
  }
  return { exportedAt: manifest.exportedAt ?? '', snapshot, prefs: withoutPin(parsePreferences(files['preferences.json'] ? json('preferences.json') : null)), blobs, dropped, missingFiles };
}

/** Combines two datasets record by record. The most recently edited copy wins. */
export async function mergeBackup(current: Snapshot, incoming: Backup, adapter: StorageAdapter): Promise<{ snapshot: Snapshot; blobs: Map<ID, Blob> }> {
  const snapshot = emptySnapshot();
  for (const t of TABLES) {
    const rows = new Map<ID, { id: ID; updatedAt: number }>(current[t].map((r) => [r.id, r]));
    for (const r of incoming.snapshot[t]) {
      const mine = rows.get(r.id);
      if (!mine || r.updatedAt > mine.updatedAt) rows.set(r.id, r);
    }
    (snapshot[t] as unknown[]) = [...rows.values()];
  }
  const blobs = new Map<ID, Blob>();
  for (const id of await adapter.blobIds()) {
    const blob = await adapter.getBlob(id);
    if (blob) blobs.set(id, blob);
  }
  for (const [id, blob] of incoming.blobs) if (!blobs.has(id)) blobs.set(id, blob);
  return { snapshot, blobs };
}
