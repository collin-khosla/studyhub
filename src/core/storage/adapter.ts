import type { ID, Op, Snapshot } from '../types';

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
  /** Applies every operation or none of them. */
  commit(ops: Op[]): Promise<void>;
  getBlob(id: ID): Promise<Blob | null>;
  blobIds(): Promise<ID[]>;
  /** Atomically swaps the entire dataset. */
  replaceAll(snapshot: Snapshot, blobs: Map<ID, Blob>): Promise<void>;
  close(): void;
}

export class StorageError extends Error {
  constructor(message: string, readonly reason: 'quota' | 'blocked' | 'unknown', cause?: unknown) {
    super(message, { cause });
    this.name = 'StorageError';
  }
}

export const toStorageError = (e: unknown): StorageError => {
  if (e instanceof StorageError) return e;
  const name = e instanceof DOMException || e instanceof Error ? e.name : '';
  if (name === 'QuotaExceededError')
    return new StorageError('There is no storage space left for this. Free some space and try again.', 'quota', e);
  return new StorageError('StudyHub could not save to this browser’s storage.', 'unknown', e);
};
