/**
 * Where this window keeps its data.
 *
 * Opening StudyHub with ?sandbox gives a test environment: the same app on its own database and its
 * own settings, so trying things out can't touch real work. Every storage name is made here for that reason.
 */
export const SANDBOX = typeof location !== 'undefined' && new URLSearchParams(location.search).has('sandbox');
/** The name of the database, of the channel between tabs, and the start of every storage key. */
export const SPACE = SANDBOX ? 'studyhub-sandbox' : 'studyhub';
export const storageKey = (name: string) => `${SPACE}.${name}`;

/** Forgets what this environment keeps outside the database, except the names listed. */
export const clearStorageKeys = (keep: string[] = []) => {
  const kept = new Set(keep.map(storageKey));
  for (const store of [() => localStorage, () => sessionStorage]) {
    try {
      const s = store();
      for (const k of Object.keys(s)) if (k.startsWith(`${SPACE}.`) && !kept.has(k)) s.removeItem(k);
    } catch { /* Storage is blocked, so there is nothing to clear. */ }
  }
};
