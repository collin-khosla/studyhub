import { Check, Flag, Repeat } from 'lucide-react';
import type { CSSProperties } from 'react';
import { fmt, fmtTime } from '@/core/dates';
import { usePrefs } from '@/core/preferences';
import type { Occurrence } from '@/core/services/recurrence';
import { useData } from '@/core/store';
import { cx, tone, TypeGlyph } from '@/ui';
import type { Segment } from './layout';
import { useColor, type CalendarActions, type CalendarDrag } from './model';

export const useLabel = () => {
  const types = useData((s) => s.itemTypes), subjects = useData((s) => s.subjects);
  const mode = usePrefs((p) => p.calendar.timeFormat);
  return (o: Occurrence) => {
    const type = types[o.item.typeId];
    const day = (d: string) => fmt(d, { month: 'long', day: 'numeric' });
    const when = type?.tracksCompletion ? `${o.start !== o.end ? `from ${day(o.start)}, ` : ''}due ${day(o.end)}` : o.start === o.end ? day(o.end) : `${day(o.start)} to ${day(o.end)}`;
    const { startTime, endTime } = o.item;
    const time = [startTime, (startTime || type?.tracksCompletion) && endTime].filter((t): t is string => !!t).map((t) => fmtTime(t, mode)).join(' to ');
    return [type?.name, subjects[o.item.subjectId ?? '']?.name, when, time, o.item.location && `at ${o.item.location}`, o.done && 'completed'].filter(Boolean).join(', ');
  };
};

/**
 * A range reads as a light track that ends in a solid "Due" cap, so the working
 * time and the deadline are never confused.
 */
export function Chip({ seg, drag, actions, style }: { seg: Segment; drag: CalendarDrag; actions: CalendarActions; style?: CSSProperties }) {
  const { occ, startsHere, endsHere, span } = seg;
  const color = useColor();
  const label = useLabel();
  const mode = usePrefs((p) => p.calendar.timeFormat);
  const type = useData((s) => s.itemTypes[occ.item.typeId]);
  const task = type?.tracksCompletion ?? true;
  const single = occ.start === occ.end;
  const time = occ.item.startTime ?? (task ? occ.item.endTime : null);
  return (
    <div className={cx('chip-pos', !startsHere && 'from-before', !endsHere && 'continues')} style={style}>
      <button type="button" data-occ={occ.key} style={tone(color(occ.item))}
        className={cx('ev tone', task ? 'is-task' : 'is-event', single ? 'single' : 'range', !task && time && single && 'timed', occ.done && 'done', drag.dragging === occ.key && 'lifted')}
        onPointerDown={(e) => drag.grab(e, occ, 'move')} onClick={(e) => { e.stopPropagation(); if (!drag.wasDrag()) actions.open(occ, e.currentTarget); }}>
        {task && single && <span className="ev-box" aria-hidden>{occ.done && <Check size={9} strokeWidth={4} />}</span>}
        {!task && <TypeGlyph type={type} size={12} plain />}
        {time && single && <span className="ev-time num" aria-hidden>{fmtTime(time, mode).replace(':00', '').replace(' AM', 'a').replace(' PM', 'p')}</span>}
        <span className="ev-title">{occ.item.title}</span>
        {occ.item.repeat && span > 1 && <Repeat size={11} aria-hidden />}
        {task && !single && endsHere && <span className="ev-due">{occ.done ? <Check size={11} strokeWidth={3.4} aria-hidden /> : <Flag size={10} fill="currentColor" aria-hidden />}{occ.done ? 'Done' : 'Due'}</span>}
        <span className="sr-only">, {label(occ)}</span>
      </button>
      {startsHere && !single && <span className="ev-handle left" onPointerDown={(e) => drag.grab(e, occ, 'start')} />}
      {endsHere && <span className="ev-handle right" onPointerDown={(e) => drag.grab(e, occ, 'end')} />}
    </div>
  );
}
