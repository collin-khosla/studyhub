import { useEffect, useRef } from 'react';
import { addDays, fmt, dayOfMonth, fmtTime, fromMinutes, range, startOfWeek, toMinutes } from '@/core/dates';
import { usePrefs } from '@/core/preferences';
import { useData } from '@/core/store';
import { useNow } from '@/core/state/now';
import type { ISODate } from '@/core/types';
import { MapPin } from 'lucide-react';
import { isOvernight } from '@/core/services/schedule';
import { cx, tone, TypeGlyph } from '@/ui';
import { Chip, useLabel } from './Chip';
import { inColumn, isTimed, layoutDay, layoutRow } from './layout';
import { useCalendarDrag, useColor, useOccurrences, type CalendarActions } from './model';

/** Week and day are the same view with a different number of columns. */
export function TimeGrid({ date, days: count, actions }: { date: ISODate; days: 1 | 3 | 7; actions: CalendarActions }) {
  const now = useNow();
  const { weekStart, timeFormat, dayStart } = usePrefs((p) => p.calendar);
  const first = count === 7 ? startOfWeek(date, weekStart) : date;
  const days = range(first, count);
  const drag = useCalendarDrag(actions);
  const occs = drag.applied(useOccurrences(first, addDays(first, count - 1)));
  const segs = layoutRow(occs.filter((o) => !isTimed(o)), first, count);
  const color = useColor();
  const label = useLabel();
  const types = useData((s) => s.itemTypes);
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => { const el = scroll.current; if (el) el.scrollTop = (dayStart / 24) * el.scrollHeight - 6; }, [dayStart]);
  const cols = { gridTemplateColumns: `var(--gutter) repeat(${count}, minmax(0, 1fr))` };

  return (
    <div className="tg">
      <div className="tg-head" style={cols}>
        <span />
        {days.map((d) => (
          <button key={d} type="button" className={cx('tg-day', d === now.today && 'today')} aria-current={d === now.today ? 'date' : undefined} onClick={() => actions.goDay(d)}>
            <span>{fmt(d, { weekday: 'short' })}</span> <b className="num">{dayOfMonth(d)}</b><span className="sr-only">, open day</span>
          </button>
        ))}
      </div>
      <div className="tg-all" style={cols}>
        <span className="tg-all-label">All day</span>
        <div className="tg-all-cells" style={{ gridColumn: `2 / span ${count}`, gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
          {days.map((d) => <div key={d} data-day={d} className={cx(drag.sweep && !drag.sweep.startTime && d >= drag.sweep.start && d <= drag.sweep.end && 'swept')} onPointerDown={(e) => drag.sweepDays(e, d)} onClick={(e) => !drag.wasDrag() && actions.create({ start: d, end: d }, e.currentTarget)} />)}
          <div className="tg-lanes" style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
            {segs.map((s) => <Chip key={s.occ.key} seg={s} drag={drag} actions={actions} style={{ gridColumn: `${s.col + 1} / span ${s.span}`, gridRow: s.lane + 1 }} />)}
          </div>
        </div>
      </div>
      <div className="tg-scroll" ref={scroll} tabIndex={0} role="region" aria-label="Hours">
        <div className="tg-body" style={cols}>
          <div className="tg-hours" aria-hidden>{Array.from({ length: 23 }, (_, i) => <span key={i} className="num" style={{ top: `${((i + 1) / 24) * 100}%` }}>{fmtTime(fromMinutes((i + 1) * 60), timeFormat)}</span>)}</div>
          {days.map((d) => (
            <div key={d} data-day={d} data-timed="1" className={cx('tg-col', d === now.today && 'today')} onPointerDown={(e) => drag.sweepTime(e, d)}
              onClick={(e) => {
                if (drag.wasDrag()) return;
                const r = e.currentTarget.getBoundingClientRect();
                const m = Math.floor((((e.clientY - r.top) / r.height) * 1440) / 30) * 30;
                actions.create({ start: d, end: d, startTime: fromMinutes(m), endTime: fromMinutes(m + 60) }, new DOMRect(r.left, r.top + (m / 1440) * r.height, r.width, 48));
              }}>
              {drag.sweep?.startTime && drag.sweep.start === d && <div className="tg-sweep num" style={{ top: `${(toMinutes(drag.sweep.startTime) / 1440) * 100}%`, height: `${((toMinutes(drag.sweep.endTime!) - toMinutes(drag.sweep.startTime)) / 1440) * 100}%` }}>{fmtTime(drag.sweep.startTime, timeFormat)} to {fmtTime(drag.sweep.endTime!, timeFormat)}</div>}
              {layoutDay(occs.filter((o) => inColumn(o, d)), d).map(({ occ, top, height, left, width }) => (
                <div key={occ.key} className={cx('tg-pos', occ.start < d && 'from-before', occ.end > d && 'continues')} style={{ top: `${top * 100}%`, height: `${height * 100}%`, left: `${left * 100}%`, width: `${width * 100}%` }}>
                  <button type="button" className={cx('tg-ev tone', occ.done && 'done', drag.dragging === occ.key && 'lifted', height < 0.03 && 'short', height * 1440 < (occ.item.location ? 90 : 60) && 'snug')} data-occ={occ.key} style={tone(color(occ.item))}
                    onPointerDown={(e) => drag.grab(e, occ, isOvernight(occ) ? 'move' : 'time-move')} onClick={(e) => { e.stopPropagation(); if (!drag.wasDrag()) actions.open(occ, e.currentTarget); }}>
                    <strong>{height * 1440 >= 45 && width >= (count === 1 ? 0.2 : 0.5) && <TypeGlyph type={types[occ.item.typeId]} size={12} plain />}{occ.item.title}</strong> <span className="num">{fmtTime(occ.item.startTime!, timeFormat)}{occ.item.endTime ? ` to ${fmtTime(occ.item.endTime, timeFormat)}` : ''}</span>
                    {/* Needs about an hour of height. Shorter blocks keep to title and time, and the full details are one click away. */}
                    {occ.item.location && height * 1440 >= 60 && <span className="tg-place" aria-hidden><MapPin size={11} /><span className="truncate">{occ.item.location}</span></span>}<span className="sr-only">, {label(occ)}</span>
                  </button>
                  {!isOvernight(occ) && <span className="tg-handle" onPointerDown={(e) => drag.grab(e, occ, 'time-end')} />}
                </div>
              ))}
              {d === now.today && <div className="now-line" style={{ top: `${(toMinutes(now.time) / 1440) * 100}%` }} aria-hidden />}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
