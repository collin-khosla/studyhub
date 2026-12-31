import { CalendarDays, Clock, CornerDownLeft, Flag, MapPin, Plus } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { dueLabel, SIZE_LABEL } from '@/core/services/priority';
import { fmtTime } from '@/core/dates';
import { prefs, usePrefs } from '@/core/preferences';
import { TYPE } from '@/core/schema';
import { entryTimes, quickParse, type ParsedEntry } from '@/core/services/quickParse';
import { createSaved } from '@/core/services/records';
import { useNow } from '@/core/state/now';
import { get, useRecord, useSubjects } from '@/core/store';
import type { ID, Item } from '@/core/types';
import { Button, cx, SizeGlyph, SubjectChip, TypeGlyph } from '@/ui';
import { isScheduled, isTaskType } from './itemActions';

export const draftFrom = (p: ParsedEntry, fallback: ID, subjectId: ID | null): Partial<Item> => {
  const typeId = p.typeId ?? fallback;
  const task = isTaskType(typeId);
  return {
    title: p.title, typeId, location: p.location, subjectId: p.subjectId ?? subjectId, priority: p.priority, tags: p.tags,
    size: task ? (p.size ?? prefs().todo.defaultSize) : null, ...entryTimes(p, !isScheduled(typeId), typeId === TYPE.appointment ? prefs().calendar.appointmentLength : undefined),
  };
};

/** One line in, one structured item out. The chips show how it was understood before you commit. */
export function QuickAdd({ autoFocus, onAdded, onMore, large, subjectId = null }: { autoFocus?: boolean; onAdded?: (i: Item, keepOpen: boolean) => void; onMore?: (d: Partial<Item>) => void; large?: boolean; subjectId?: ID | null }) {
  const [text, setText] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  const subjects = useSubjects();
  const { today } = useNow();
  const mode = usePrefs((p) => p.calendar.timeFormat);
  const parsed = useMemo(() => quickParse(text, today, subjects), [text, today, subjects]);
  const type = useRecord('itemTypes', parsed.typeId ?? TYPE.task);
  const draft = draftFrom(parsed, TYPE.task, subjectId);
  const add = async (keepOpen: boolean) => {
    // Input made only of a date or subject still becomes a task, named after what was typed.
    const title = draft.title || text.trim();
    if (!title) return ref.current?.focus();
    const item = await createSaved('items', { ...draft, title });
    if (!item) return; // Not saved, so the line stays put.
    setText('');
    onAdded?.(item, keepOpen);
  };
  const time = draft.startTime ? `${fmtTime(draft.startTime, mode)}${draft.endTime ? ` to ${fmtTime(draft.endTime, mode)}` : ''}` : draft.endTime ? fmtTime(draft.endTime, mode) : null;
  return (
    <form className={cx('quick-add', large && 'large')} onSubmit={(e) => { e.preventDefault(); void add(false); }}>
      <div className="quick-line">
        <Plus size={18} aria-hidden />
        <input ref={ref} autoFocus={autoFocus} value={text} aria-label="Add a task" placeholder={large ? 'Lab report due Friday 5pm #science ~large' : 'Add a task. Try “Essay due Friday #english”'} autoComplete="off"
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); void add(true); } }} />
        {text.trim() && !large && <Button size="sm" variant="primary" type="submit">Add</Button>}
      </div>
      {text.trim() && (
        <div className="quick-chips" aria-live="polite">
          <span className="chip"><TypeGlyph type={type} size={13} />{get('itemTypes', type?.id)?.name ?? 'Task'}</span>
          <span className="chip"><CalendarDays size={12} aria-hidden />{draft.end ? dueLabel(draft.start ?? draft.end, today) : 'No date'}</span>
          {time && <span className="chip"><Clock size={12} aria-hidden />{time}</span>}
          {draft.location && <span className="chip"><MapPin size={12} aria-hidden /><span className="truncate">{draft.location}</span></span>}
          {draft.size && <span className="chip"><SizeGlyph size={draft.size} />{SIZE_LABEL[draft.size]}</span>}
          {draft.priority !== 'auto' && <span className="chip"><Flag size={12} aria-hidden />{draft.priority} priority</span>}
          <SubjectChip id={draft.subjectId ?? null} />
          {parsed.tags.map((t) => <span key={t} className="chip">#{t}</span>)}
        </div>
      )}
      {large && (
        <div className="quick-foot">
          <p className="muted">Dates, times, <kbd>#subject</kbd>, <kbd>@ place</kbd>, <kbd>~large</kbd> and <kbd>!high</kbd> are understood.</p>
          {onMore && <Button variant="ghost" onClick={() => onMore(draft)}>More options</Button>}
          <Button variant="primary" type="submit" disabled={!text.trim()}>Add <CornerDownLeft size={15} aria-hidden /></Button>
        </div>
      )}
    </form>
  );
}
