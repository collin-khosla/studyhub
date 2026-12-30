import type { ID, RichDoc } from '@/core/types';

/**
 * Closing a tab can cut off an IndexedDB write. localStorage is synchronous, so the
 * last unsaved keystrokes are parked there and picked up when the note is next opened.
 */
export interface Draft { title: string; content: RichDoc; text: string; at: number }
const key = (id: ID) => `studyhub.draft.${id}`;
export const parkDraft = (id: ID, d: Draft) => { try { localStorage.setItem(key(id), JSON.stringify(d)); } catch { /* Too large; the regular save is already under way. */ } };
export const clearDraft = (id: ID) => { try { localStorage.removeItem(key(id)); } catch { /* Nothing to clear. */ } };
/** Returns a parked draft only if it is newer than what was saved. */
export const readDraft = (id: ID, savedAt: number): Draft | null => {
  try {
    const d = JSON.parse(localStorage.getItem(key(id)) ?? 'null') as Draft | null;
    if (d && d.at > savedAt && d.content?.type === 'doc') return d;
    if (d) clearDraft(id);
  } catch { clearDraft(id); }
  return null;
};
