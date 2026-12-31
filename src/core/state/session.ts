import { create } from 'zustand';
import { storageKey } from '../env';
import type { AppId } from '../preferences';
import type { ID, ISODate } from '../types';

/** Where the person left off in each app. Survives refreshes; separate from preferences and never exported. */
export interface Session {
  lastApp: AppId;
  calendar: { view: 'month' | 'week' | 'day' | 'agenda' | null; date: ISODate | null; side: boolean; hidden: string[] };
  todo: { selected: string | null; subjects: string[]; types: string[]; sizes: string[] };
  notes: { noteId: ID | null; scope: string; sort: 'edited' | 'created' | 'title'; pane: 'list' | 'note' };
  archive: { scope: string; view: 'folders' | 'grid' | 'list'; sort: 'newest' | 'name' | 'size' | 'type'; kind: string | null };
  settings: { section: string; admin: string };
  /** The welcome was asked for again, so it shows even though there is work already. */
  home: { welcome: boolean };
}
const DEFAULT: Session = {
  lastApp: 'calendar',
  calendar: { view: null, date: null, side: true, hidden: [] },
  todo: { selected: null, subjects: [], types: [], sizes: [] },
  notes: { noteId: null, scope: 'all', sort: 'edited', pane: 'list' },
  archive: { scope: 'all', view: 'folders', sort: 'newest', kind: null },
  settings: { section: 'appearance', admin: 'overview' },
  home: { welcome: false },
};
const KEY = storageKey('session');
const VISIT = storageKey('visit');
const load = (): Session => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Session>;
    return Object.fromEntries(Object.entries(DEFAULT).map(([k, d]) => {
      const v = s[k as keyof Session];
      return [k, typeof d === 'object' ? { ...d, ...(typeof v === 'object' ? v : {}) } : (v ?? d)];
    })) as unknown as Session;
  } catch { return DEFAULT; }
};
/** A refresh continues where you were. A new visit starts today, in the view chosen in Settings. */
const refreshed = (() => { try { const v = sessionStorage.getItem(VISIT); sessionStorage.setItem(VISIT, '1'); return !!v; } catch { return false; } })();
export const useSession = create<Session>()(() => { const s = load(); return refreshed ? s : { ...s, calendar: { ...s.calendar, view: null, date: null } }; });
useSession.subscribe((s) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* Not essential. */ } });

type AppSection = Exclude<keyof Session, 'lastApp'>;
export const setSession = <K extends AppSection>(key: K, patch: Partial<Session[K]>) =>
  useSession.setState((s) => ({ [key]: { ...s[key], ...patch } }) as Partial<Session>);
