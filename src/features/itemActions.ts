import { addDays, diffDays, fmt, toMinutes } from '@/core/dates';
import { prefs } from '@/core/preferences';
import { TYPE } from '@/core/schema';
import { create, detach, endBefore, restore, seriesDates, setDone, skipOccurrence, splitSeries, trash, update } from '@/core/services/records';
import { anchorOf } from '@/core/services/recurrence';
import { endAfter } from '@/core/services/schedule';
import { useNow } from '@/core/state/now';
import { get } from '@/core/store';
import type { ID, ISODate, Item, TableName } from '@/core/types';
import { editItem, openNote } from '@/shell/shellStore';
import { pickOne, toast } from '@/ui';

export const isTaskType = (typeId: ID) => get('itemTypes', typeId)?.tracksCompletion ?? true;

export const isScheduled = (typeId: ID) => { const t = get('itemTypes', typeId); return t ? !t.tracksCompletion || t.expires : false; };

export const newItem = (draft: Partial<Item> = {}) => editItem({ draft });
export const newAssignment = () => {
  const { today } = useNow.getState();
  newItem({ typeId: TYPE.assignment, start: today, end: addDays(today, 7), size: prefs().todo.defaultSize });
};
export const newTask = () => newItem({ typeId: TYPE.task, size: prefs().todo.defaultSize });
export const newEvent = () => { const { today } = useNow.getState(); newItem({ typeId: TYPE.event, start: today, end: today }); };
/** Starts at the next full hour, or at nine on another day, for as long as appointments usually take. */
export const newAppointment = (date?: ISODate) => {
  const { today, time } = useNow.getState();
  const from = date && date !== today ? { end: date, endTime: '09:00' } : endAfter(today, '00:00', (Math.floor(toMinutes(time) / 60) + 1) * 60);
  newItem({ typeId: TYPE.appointment, start: from.end, startTime: from.endTime, ...endAfter(from.end, from.endTime, prefs().calendar.appointmentLength) });
};
export const newNote = (draft: Parameters<typeof create<'notes'>>[1] = {}, beside = false) => { const n = create('notes', draft); openNote(n.id, beside); return n; };

export const toggleDone = (item: Item, done: boolean, occurrence: ISODate | null = null) => {
  void setDone(item.id, done, occurrence).then(() => { if (done) toast(`Completed “${item.title}”`, { action: { label: 'Undo', run: () => void setDone(item.id, false, occurrence) } }); }, () => {});
};

/** Deletes with an undo instead of a warning, because nothing is lost. */
export const removeRecords = (targets: { table: TableName; id: ID }[], what: string) => {
  void trash(targets).then(() => toast(`Deleted ${what}`, { action: { label: 'Undo', run: () => void restore(targets) } }), () => {});
};

type Scope = 'one' | 'later' | 'all';
/** Which part of a repeating item a change applies to. Null means the person backed out. */
const scopeOf = async (verb: 'Change' | 'Delete', item: Item, date: ISODate, offered: Scope[]): Promise<Scope | null> => {
  const first = anchorOf(item) === date;
  const day = fmt(date, { weekday: 'long', month: 'long', day: 'numeric' });
  const all = { one: { label: 'Only this one', hint: day }, later: { label: 'This and later ones', hint: `From ${day} on. Earlier ones stay as they are.` }, all: { label: 'All of them', hint: 'Including earlier ones' } };
  // On the first one, "this and later" and "all" are the same thing.
  const options = offered.filter((s) => s !== 'later' || !first).map((value) => ({ value, ...all[value], ...(value === 'all' && first && { hint: 'The whole series' }) }));
  return options.length === 1 ? options[0].value : pickOne({ title: `${verb} a repeating item`, body: `“${item.title}” repeats. What should this ${verb === 'Delete' ? 'delete' : 'change'}?`, options });
};
const worked = (p: Promise<unknown> | undefined) => (p ? p.then(() => true, () => false) : Promise.resolve(false));

export async function deleteItem(item: Item, occurrence: ISODate | null = null): Promise<boolean> {
  if (item.repeat && occurrence) {
    const scope = await scopeOf('Delete', item, occurrence, ['one', 'later', 'all']);
    if (!scope) return false;
    if (scope !== 'all') {
      const { repeat, skips, done } = item;
      const ok = await worked(scope === 'one' ? skipOccurrence(item.id, occurrence) : endBefore(item.id, occurrence));
      if (ok) toast(scope === 'one' ? 'Deleted one occurrence' : 'Deleted this and later ones', { action: { label: 'Undo', run: () => void update('items', item.id, { repeat, skips, done }) } });
      return ok;
    }
  }
  removeRecords([{ table: 'items', id: item.id }], `“${item.title}”`);
  return true;
}

/** Saves edits made to an item, asking about scope when it repeats. False if cancelled or not saved. */
export async function saveItem(item: Item, patch: Partial<Item>, occurrence: ISODate | null): Promise<boolean> {
  if (!item.repeat || !occurrence) return worked(update('items', item.id, { ...patch, ...(item.repeat && patch.repeat === null && { skips: [], done: {}, completedAt: null }) }));
  const { repeat, ...rest } = patch;
  const span = item.start && item.end ? diffDays(item.start, item.end) : 0;
  const start = patch.start !== undefined ? patch.start : item.start && occurrence;
  const end = patch.end !== undefined ? patch.end : addDays(occurrence, span);

  if (repeat === null) {
    const keep = anchorOf(item) === occurrence ? 'only' : await pickOne({
      title: 'Stop repeating?', body: `“${item.title}” repeats. What should happen to the others?`,
      options: [{ value: 'earlier', label: 'Keep the earlier ones', hint: 'They stay as they were. Later ones go away.' }, { value: 'only', label: 'Keep only this one', hint: 'Earlier and later ones go away.' }],
    });
    if (!keep) return false;
    if (keep === 'earlier') return worked(splitSeries(item.id, occurrence, { ...patch, start, end })?.saved);
    return worked(update('items', item.id, { ...patch, start, end, skips: [], done: {}, completedAt: item.done[occurrence] ?? null }));
  }
  const ruleChanged = repeat !== undefined && JSON.stringify(repeat) !== JSON.stringify(item.repeat);
  // A single occurrence can't have a different rule, so that choice is left out when the rule changed.
  const scope = await scopeOf('Change', item, occurrence, ruleChanged ? ['later', 'all'] : ['one', 'later', 'all']);
  if (!scope) return false;
  if (scope === 'one') return worked(detach(item.id, occurrence, rest)?.saved);
  if (scope === 'later') return worked(splitSeries(item.id, occurrence, { ...(ruleChanged ? patch : rest), start, end })?.saved);
  return worked(update('items', item.id, { ...rest, ...(end && seriesDates(item, occurrence, start, end)), ...(ruleChanged && { repeat }) }));
}
export const moveItem = (item: Item, occurrence: ISODate | null, patch: Pick<Partial<Item>, 'start' | 'end' | 'startTime' | 'endTime'>) => {
  const before = { start: item.start, end: item.end, startTime: item.startTime, endTime: item.endTime };
  return saveItem(item, patch, item.repeat ? occurrence : null).then((ok) => {
    if (ok) toast(`Moved “${item.title}”`, item.repeat ? {} : { action: { label: 'Undo', run: () => void update('items', item.id, before) } });
    return ok;
  });
};
