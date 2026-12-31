import { mergeBackup } from './services/backup';
import { recoverDrafts } from './services/drafts';
import { emptyTrash } from './services/records';
import { noteError } from './state/errors';
import { StorageError } from './storage/adapter';
import { IndexedDbAdapter } from './storage/indexeddb';
import { MemoryAdapter } from './storage/memory';
import { currentSnapshot, getAdapter, initStore, useStorage } from './store';
import type { ID } from './types';

const asError = (e: unknown) => (e instanceof StorageError ? e : new StorageError('The browser couldn’t open the place your work is stored.', 'unreadable', e));
export type Recovered = Awaited<ReturnType<typeof recoverDrafts>>;

/**
 * Opens the database. If the browser has no storage at all, the app still runs and says that
 * nothing is kept. If there may be saved work that can't be opened, it stops and says so,
 * because showing an empty app would look like everything was lost.
 */
export async function openStorage(): Promise<Recovered | null> {
  useStorage.setState({ status: 'loading', problem: null });
  try {
    await initStore(new IndexedDbAdapter());
    const drafts = await recoverDrafts();
    // Recently deleted keeps things for 30 days.
    void emptyTrash(Date.now() - 30 * 86_400_000);
    setTimeout(() => void getAdapter().tidy?.().catch(() => {}), 5000);
    return drafts;
  } catch (e) {
    const problem = asError(e);
    console.warn('Storage could not be opened:', problem.reason, problem.cause);
    noteError('storage', problem);
    if (problem.reason === 'blocked') await runTemporarily(problem);
    else useStorage.setState({ status: 'failed', problem });
    return null;
  }
}

/** Runs from memory only. Nothing on disk is touched. */
export async function runTemporarily(problem: StorageError | null = useStorage.getState().problem) {
  await initStore(new MemoryAdapter());
  useStorage.setState({ problem });
}

/** From memory back to real storage, taking along everything made in between. */
export async function moveToStorage(): Promise<void> {
  const memory = getAdapter();
  const snapshot = currentSnapshot();
  const { problem } = useStorage.getState();
  const blobs = new Map<ID, Blob>();
  for (const id of await memory.blobIds()) blobs.set(id, (await memory.getBlob(id))!);
  try {
    await initStore(new IndexedDbAdapter());
    await mergeBackup({ snapshot, blobs }, getAdapter());
  } catch (e) {
    if (getAdapter() !== memory) await initStore(memory);
    useStorage.setState({ problem });
    throw asError(e);
  }
}
