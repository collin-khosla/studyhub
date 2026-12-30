import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { StorageError } from '@/core/storage/adapter';
import { IndexedDbAdapter } from '@/core/storage/indexeddb';
import { MemoryAdapter } from '@/core/storage/memory';
import { emptyTrash } from '@/core/services/records';
import { initStore, onStorageError } from '@/core/store';
import { toast } from '@/ui';
import { App } from './App';
import './styles/fonts';
import './styles/tokens.css';
import './styles/base.css';
import './styles/ui.css';
import './styles/shell.css';

onStorageError((e: StorageError) => toast(`${e.message} Your last change was undone.`, { tone: 'error' }));

async function boot() {
  try {
    await initStore(new IndexedDbAdapter());
    // Recently deleted keeps things for 30 days.
    void emptyTrash(Date.now() - 30 * 86_400_000);
  } catch (e) {
    console.error('IndexedDB is unavailable', e);
    await initStore(new MemoryAdapter());
    toast('This browser is blocking storage, so nothing will be saved after you close this tab. Turn off private browsing or allow site data.', { tone: 'error' });
  }
}
void boot();
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
