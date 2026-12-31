import { create } from 'zustand';
import { storageKey } from '../env';

/** What the Creator console was used for on this device. Fixed phrases only: never a password, a token, or anything someone wrote. */
export const ADMIN_EVENTS = {
  unlock: 'Console unlocked', lock: 'Console locked', expire: 'Locked after a while without use', export: 'Backup exported', validate: 'Backup checked', import: 'Backup imported',
  integrity: 'Integrity check run', repair: 'Broken links repaired', recover: 'Loose files recovered', remove: 'Loose files deleted', search: 'Search index rebuilt', restore: 'Deleted item restored', empty: 'Recently deleted emptied',
  theme: 'Theme changed', defaults: 'Defaults changed', category: 'Type edited', flag: 'Experimental feature changed', report: 'Diagnostic report exported', offline: 'Offline copy repaired', welcome: 'Welcome shown again', errors: 'Error list cleared', demo: 'Demo data added', reset: 'Everything reset', clear: 'Activity cleared',
} as const;
export type AdminEvent = keyof typeof ADMIN_EVENTS;
export interface AdminEntry { at: number; what: AdminEvent; note?: string }

const KEY = storageKey('adminLog');
const MOST = 200;
const load = (): AdminEntry[] => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((e): e is AdminEntry => typeof e?.at === 'number' && Object.hasOwn(ADMIN_EVENTS, e?.what)).slice(-MOST) : [];
  } catch { return []; }
};
export const useAdminLog = create<{ list: AdminEntry[] }>()(() => ({ list: load() }));
/** The note is for counts and names of settings. */
export const logAdmin = (what: AdminEvent, note?: string) => {
  const list = [...load(), { at: Date.now(), what, ...(note && { note: note.slice(0, 80) }) }].slice(-MOST);
  useAdminLog.setState({ list });
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* Kept until the tab closes. */ }
};
export const clearAdminLog = () => { try { localStorage.removeItem(KEY); } catch { /* Nothing was stored. */ } useAdminLog.setState({ list: [] }); logAdmin('clear'); };
