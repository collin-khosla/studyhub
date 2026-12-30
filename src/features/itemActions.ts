import { addDays, fmt } from '@/core/dates';
import { prefs } from '@/core/preferences';
import { TYPE } from '@/core/schema';
import { create, detach, restore, seriesDates, setDone, skipOccurrence, trash, update } from '@/core/services/records';
import { useNow } from '@/core/state/now';
import { get } from '@/core/store';
import type { ID, ISODate, Item, TableName } from '@/core/types';
import { editItem, openNote } from '@/shell/shellStore';
import { choose, toast } from '@/ui';

export const isTaskType = (typeId: ID) => get('itemTypes', typeId)?.tracksCompletion ?? true;

export const isScheduled = (typeId: ID) => { const t = get('itemTypes', typeId); return t ? !t.tracksCompletion || t.expires : false; };

export const newItem = (draft: Partial<Item> = {}) => editItem({ draft });
export const newAssignment = () => {
  const { today } = useNow.getState();
  newItem({ typeId: TYPE.assignment, start: today, end: addDays(today, 7), size: prefs().todo.defaultSize });
};
export const newTask = () => newItem({ typeId: TYPE.task, size: prefs().todo.defaultSize });
export const newEvent = () => { const { today } = useNow.getState(); newItem({ typeId: TYPE.event, start: today, end: today }); };
export const newNote = (draft: Parameters<typeof create<'notes'>>[1] = {}, beside = false) => { const n = create('notes', draft); openNote(n.id, beside); return n; };

export const toggleDone = (item: Item, done: boolean, occurrence: ISODate | null = null) => {
  void setDone(item.id, done, occurrence);
  if (done) toast(`Completed “${item.title}”`, { action: { label: 'Undo', run: () => void setDone(item.id, false, occurrence) } });
};

/** Deletes with an undo instead of a warning, because nothing is lost. */
export const removeRecords = (targets: { table: TableName; id: ID }[], what: string) => {
  void trash(targets);
  toast(`Deleted ${what}`, { action: { label: 'Undo', run: () => void restore(targets) } });
};

/** Which part of a repeating item a change applies to. Null means the person backed out. */
const scopeOf = async (verb: string, date: ISODate) => {
  const a = await choose({ title: `${verb} a repeating item`, body: `This item repeats. You can ${verb.toLowerCase()} only the one on ${fmt(date, { weekday: 'long', month: 'long', day: 'numeric' })}, or all of them.`, action: 'All of them', alt: 'Only this one' });
  return a === 'yes' ? 'all' : a === 'alt' ? 'one' : null;
};

export async function deleteItem(item: Item, occurrence: ISODate | null = null): Promise<boolean> {
  if (item.repeat && occurrence) {
    const scope = await scopeOf('Delete', occurrence);
    if (!scope) return false;
    if (scope === 'one') {
      const skips = item.skips;
      void skipOccurrence(item.id, occurrence);
      toast('Deleted one occurrence', { action: { label: 'Undo', run: () => void update('items', item.id, { skips }) } });
      return true;
    }
  }
  removeRecords([{ table: 'items', id: item.id }], `“${item.title}”`);
  return true;
}

/** Saves edits made to an item, asking about scope when it repeats. Returns false if cancelled. */
export async function saveItem(item: Item, patch: Partial<Item>, occurrence: ISODate | null): Promise<boolean> {
  if (!item.repeat || !occurrence) { void update('items', item.id, patch); return true; }
  const start = patch.start !== undefined ? patch.start : item.start && occurrence;
  const end = patch.end ?? occurrence;
  // Changing or ending the repeat rule itself only makes sense for the whole series.
  const ruleChanged = patch.repeat !== undefined && JSON.stringify(patch.repeat) !== JSON.stringify(item.repeat);
  const scope = ruleChanged ? 'all' : await scopeOf('Change', occurrence);
  if (!scope) return false;
  if (scope === 'one') detach(item.id, occurrence, { ...patch, repeat: null });
  else {
    const dates = seriesDates(item, occurrence, start, end);
    void update('items', item.id, { ...patch, ...dates, ...(ruleChanged && { repeat: patch.repeat }) });
  }
  return true;
}
export const moveItem = (item: Item, occurrence: ISODate | null, patch: Pick<Partial<Item>, 'start' | 'end' | 'startTime' | 'endTime'>) => {
  const before = { start: item.start, end: item.end, startTime: item.startTime, endTime: item.endTime };
  return saveItem(item, patch, item.repeat ? occurrence : null).then((ok) => {
    if (ok && !item.repeat) toast(`Moved “${item.title}”`, { action: { label: 'Undo', run: () => void update('items', item.id, before) } });
    return ok;
  });
};
