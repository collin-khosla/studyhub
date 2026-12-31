import { toISO } from '@/core/dates';
import { storageKey } from '@/core/env';
import { prefs } from '@/core/preferences';
import { BackupError, createBackup } from '@/core/services/backup';
import { fmtBytes, saveAs } from '@/core/services/files';
import { noteError } from '@/core/state/errors';
import { currentSnapshot, getAdapter, saveAll } from '@/core/store';
import { toast } from '@/ui';

const LAST_BACKUP = storageKey('lastBackup');
export const lastBackup = () => { try { return Number(localStorage.getItem(LAST_BACKUP) ?? 0); } catch { return 0; } };

/** Saves everything to a file, including words typed a moment ago. */
export async function exportBackup(label = 'backup'): Promise<boolean> {
  try {
    await saveAll();
    const { file, missing } = await createBackup(currentSnapshot(), prefs(), getAdapter());
    saveAs(file, `studyhub-${label}-${toISO(new Date())}.zip`);
    try { localStorage.setItem(LAST_BACKUP, String(Date.now())); } catch { /* Only affects the reminder. */ }
    if (missing) toast(`Backup downloaded, but ${missing === 1 ? 'one file had' : `${missing} files had`} already lost ${missing === 1 ? 'its' : 'their'} contents and couldn’t be included.`, { tone: 'error' });
    else toast(`Backup downloaded and checked (${fmtBytes(file.size)})`);
    return true;
  } catch (e) {
    console.error(e);
    noteError('backup', e);
    toast(e instanceof BackupError ? e.message : 'The backup couldn’t be created. If you have very large files, close other tabs and try again.', { tone: 'error' });
    return false;
  }
}
