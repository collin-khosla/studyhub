import { storageKey } from '../env';
import { commit, useData } from '../store';
import type { ID, RichDoc } from '../types';
import { build, saveNote } from './records';

/**
 * A crash or a closed tab can cut off an IndexedDB write. localStorage is synchronous, so
 * unsaved writing is parked there every second and picked up the next time StudyHub opens.
 */
export interface Draft { title: string; content: RichDoc; text: string; at: number; /** Fingerprint of the saved note this was typed on top of. */ base: string }
const PREFIX = storageKey('draft.');

/** A quick fingerprint (cyrb53). Only used to tell whether two versions are the same. */
export const fingerprint = (title: string, content: RichDoc | null): string => {
  const s = JSON.stringify([title, content]);
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${(b >>> 0).toString(36)}${(a >>> 0).toString(36)}`;
};
const draftIds = (): ID[] => { try { return Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).map((k) => k.slice(PREFIX.length)); } catch { return []; } };
/** False when it could not be parked, which happens when a note is larger than localStorage allows. */
export const parkDraft = (id: ID, d: Draft): boolean => { try { localStorage.setItem(PREFIX + id, JSON.stringify(d)); return true; } catch { return false; } };
export const clearDraft = (id: ID) => { try { localStorage.removeItem(PREFIX + id); } catch { /* Nothing to clear. */ } };
export const clearDrafts = () => draftIds().forEach(clearDraft);
const read = (id: ID): Draft | null => {
  try { const d = JSON.parse(localStorage.getItem(PREFIX + id) ?? 'null') as Draft | null; return d?.content?.type === 'doc' ? d : null; } catch { return null; }
};

/** Held while a note is being edited, so another tab that opens meanwhile leaves its draft alone. */
export const editingLock = (id: ID) => storageKey(`editing.${id}`);
const beingEdited = async (): Promise<Set<string>> => {
  try { return new Set((await navigator.locks.query()).held?.map((l) => l.name ?? '')); } catch { return new Set(); }
};

/** Run once at startup. Writing that never reached its note goes back in, or into the version history if the note has moved on since. */
export async function recoverDrafts(): Promise<{ restored: ID[]; archived: ID[] }> {
  const out = { restored: [] as ID[], archived: [] as ID[] };
  const ids = draftIds();
  if (!ids.length) return out;
  const busy = await beingEdited();
  for (const id of ids) {
    if (busy.has(editingLock(id))) continue;
    const draft = read(id);
    const note = useData.getState().notes[id];
    const saved = note && fingerprint(note.title, note.content);
    if (!draft || !note || fingerprint(draft.title, draft.content) === saved) { clearDraft(id); continue; }
    const { title, content, text } = draft;
    try {
      // Drafts from version 1.0 have no fingerprint. Their time says whether the note was saved since.
      if (note.deletedAt === null && (draft.base ? draft.base === saved : draft.at > note.updatedAt)) {
        await saveNote(id, { title, content, text });
        out.restored.push(id);
      } else {
        await commit([{ op: 'put', table: 'revisions', value: build('revisions', { noteId: id, title, content, text }) }], { quiet: true });
        out.archived.push(id);
      }
      clearDraft(id);
    } catch { /* Still parked, and tried again next time. */ }
  }
  return out;
}
