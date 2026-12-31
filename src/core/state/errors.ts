import { create } from 'zustand';
import { storageKey } from '../env';

/** The last problems the app ran into, for the diagnostics screen. Kept on this device and never sent anywhere. */
export interface AppError { at: number; from: 'app' | 'page' | 'storage' | 'backup'; name: string; message: string }
const KEY = storageKey('errors');
const MOST = 50;

/** Error messages can quote what someone wrote, so anything in quotes, web addresses, email addresses and long numbers are blanked out before one is stored. */
export const scrub = (text: string) => text
  .replace(/\b(?:https?|blob|file|data):\S+/gi, '[address]')
  .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
  .replace(/“[^”]*”?|"[^"]*"?|`[^`]*`?|‘[^’]*’|(?<!\w)'[^']*'/g, '[…]')
  .replace(/\d{5,}/g, '[number]')
  .replace(/\s+/g, ' ').trim().slice(0, 200);

const load = (): AppError[] => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((e): e is AppError => typeof e?.at === 'number' && typeof e?.message === 'string' && typeof e?.name === 'string').slice(-MOST) : [];
  } catch { return []; }
};
export const useErrors = create<{ list: AppError[] }>()(() => ({ list: load() }));
const keep = (list: AppError[]) => { useErrors.setState({ list }); try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* Kept until the tab closes. */ } };
export const noteError = (from: AppError['from'], e: unknown) => {
  const error = e instanceof Error ? e : null;
  const next: AppError = { at: Date.now(), from, name: scrub(error?.name ?? 'Error').slice(0, 40), message: scrub(error?.message ?? String(e)) };
  const { list } = useErrors.getState(), last = list.at(-1);
  // A problem that repeats in a loop is one entry, not fifty.
  if (last && last.message === next.message && last.from === from && next.at - last.at < 60_000) return;
  keep([...list, next].slice(-MOST));
};
export const clearErrors = () => keep([]);
/** Watches for problems nothing else caught. */
export const watchErrors = () => {
  window.addEventListener('error', (e) => { if (e.error) noteError('page', e.error); });
  window.addEventListener('unhandledrejection', (e) => noteError('page', e.reason));
};
