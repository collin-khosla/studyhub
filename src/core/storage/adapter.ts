import type { ID, Op, Snapshot, TableName } from '../types';

/**
 * The only contract the app has with persistence.
 *
 * A cloud-backed version can wrap a local adapter and forward each committed
 * change set to a server, without any app or component changing.
 */
export interface StorageAdapter {
  readonly kind: 'indexeddb' | 'memory';
  open(): Promise<void>;
  /** All records except file contents, which are only read on demand. */
  loadAll(): Promise<{ snapshot: Snapshot; version: number }>;
  /** Applies every operation or none of them. Resolves only once the data is stored. */
  commit(ops: Op[]): Promise<void>;
  /** Reads single records back, to settle what two tabs disagree on. Missing ones come back undefined. */
  read(refs: { table: TableName; id: ID }[]): Promise<unknown[]>;
  getBlob(id: ID): Promise<Blob | null>;
  blobIds(): Promise<ID[]>;
  /**
   * Swaps the entire dataset. Files are stored first, one at a time, and the records change in a
   * single step at the end, so an interruption leaves the old data exactly as it was.
   */
  replaceAll(snapshot: Snapshot, blobs: Map<ID, Blob>): Promise<void>;
  /** Clears leftovers of interrupted work. Safe to call at any time. */
  tidy?(): Promise<void>;
  close(): void;
}

/**
 * quota: no room left. blocked: the browser offers no storage at all. busy: another tab is in the way.
 * newer: saved by a later version of StudyHub. unreadable: the data is there but could not be opened.
 */
export type StorageReason = 'quota' | 'blocked' | 'busy' | 'newer' | 'unreadable' | 'unknown';
export class StorageError extends Error {
  constructor(message: string, readonly reason: StorageReason, cause?: unknown) {
    super(message, { cause });
    this.name = 'StorageError';
  }
}

export const nameOf = (e: unknown) => (e instanceof DOMException || e instanceof Error ? e.name : '');
export const toStorageError = (e: unknown): StorageError => {
  if (e instanceof StorageError) return e;
  if (nameOf(e) === 'QuotaExceededError')
    return new StorageError('There is no storage space left for this. Free some space and try again.', 'quota', e);
  return new StorageError('StudyHub could not save to this browser’s storage.', 'unknown', e);
};
