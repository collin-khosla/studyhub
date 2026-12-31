import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { addDays, addMonths, dayOfMonth, fmt, isoWeek, monthOf, range, startOfMonth, startOfWeek, weekday } from '@/core/dates';
import { usePrefs } from '@/core/preferences';
import type { Occurrence } from '@/core/services/recurrence';
import { useFlags } from '@/core/state/flags';
import { useNow } from '@/core/state/now';
import type { ISODate } from '@/core/types';
import { cx, Popover, tone } from '@/ui';
import { AgendaRow } from './Agenda';
import { Chip } from './Chip';
import { hiddenPerDay, layoutRow } from './layout';
import { useCalendarDrag, useColor, useOccurrences, useSize, type CalendarActions } from './model';

const LANE = 24;
const onDay = (occs: Occurrence[], d: ISODate) => occs.filter((o) => o.start <= d && o.end >= d);

export function MonthView({ date, actions, compact, onPick }: { date: ISODate; actions: CalendarActions; compact: boolean; onPick: (d: ISODate) => void }) {
  const { today } = useNow();
  const { weekStart, weekNumbers } = usePrefs((p) => p.calendar);
  const first = startOfWeek(startOfMonth(date), weekStart);
  // Only as many weeks as the month needs, so rows stay as tall as possible.
  const weeks = useMemo(() => Array.from({ length: 6 }, (_, i) => addDays(first, i * 7)).filter((w, i) => i === 0 || monthOf(w) === monthOf(date)), [first, date]);
  const occs = useOccurrences(first, addDays(first, weeks.length * 7 - 1));
  const drag = useCalendarDrag(actions);
  const shown = drag.applied(occs);
  const color = useColor();
  const shading = useFlags((f) => f.busyShading);
  const [grid, size] = useSize<HTMLDivElement>();
  // One tab stop for the days, moved with the arrow keys, as in any calendar grid.
  const [cursor, setCursor] = useState(date);
  const refocus = useRef(false);
  const stop = cursor >= first && cursor <= addDays(first, weeks.length * 7 - 1) ? cursor : date;
  useEffect(() => {
    if (refocus.current) grid.current?.querySelector<HTMLElement>(`[data-num="${cursor}"]`)?.focus();
    refocus.current = false;
  }, [cursor, date, grid]);
  const onKeyDown = (e: KeyboardEvent) => {
    const from = (e.target as HTMLElement).dataset.num;
    if (!from || e.metaKey || e.ctrlKey || e.altKey) return;
    const moves: Record<string, () => string> = { ArrowLeft: () => addDays(from, -1), ArrowRight: () => addDays(from, 1), ArrowUp: () => addDays(from, -7), ArrowDown: () => addDays(from, 7), Home: () => startOfWeek(from, weekStart), End: () => addDays(startOfWeek(from, weekStart), 6), PageUp: () => addMonths(from, -1), PageDown: () => addMonths(from, 1) };
    const to = moves[e.key]?.();
    if (!to) return;
    e.preventDefault();
    e.stopPropagation();
    refocus.current = true;
    setCursor(to);
    if (monthOf(to) !== monthOf(date)) onPick(to);
  };
  // Week numbers follow the Thursday in each row, whichever day the week starts on.
  const weekNo = (w: string) => isoWeek(addDays(w, (11 - weekday(w)) % 7));
  const lanes = Math.max(1, Math.floor((size.height / weeks.length - 34) / LANE));

  return (
    <div className={cx('month', compact && 'compact', weekNumbers && 'with-weeks')}>
      <div className="month-head" aria-hidden>{weekNumbers && <span />}{range(first, 7).map((d) => <span key={d}>{fmt(d, { weekday: compact ? 'narrow' : 'short' })}</span>)}</div>
      <div className="month-grid" ref={grid} onKeyDown={onKeyDown} style={{ gridTemplateRows: `repeat(${weeks.length}, minmax(${compact ? 46 : 84}px, 1fr))` }}>
        {weeks.map((w) => {
          const segs = layoutRow(shown, w, 7);
          const total = Math.max(0, ...segs.map((s) => s.lane + 1));
          const visible = total > lanes ? lanes - 1 : lanes;
          const hidden = hiddenPerDay(segs, 7, visible);
          return (
            <div key={w} className="month-week">
              {weekNumbers && <span className="week-no num" aria-label={`Week ${weekNo(w)}`}>{weekNo(w)}</span>}
              {range(w, 7).map((d, i) => {
                const list = onDay(occs, d);
                const inSweep = drag.sweep && d >= drag.sweep.start && d <= drag.sweep.end;
                return (
                  <div key={d} data-day={d} data-busy={shading && list.length ? Math.min(4, Math.ceil(list.length / 2)) : undefined} className={cx('day', monthOf(d) !== monthOf(date) && 'out', d === today && 'today', inSweep && 'swept', compact && d === date && 'picked')}
                    onPointerDown={(e) => !compact && drag.sweepDays(e, d)}
                    onClick={(e) => { if (compact) onPick(d); else if (!drag.wasDrag()) actions.create({ start: d, end: d }, e.currentTarget); }}>
                    <button type="button" className="day-num num" data-num={d} tabIndex={d === stop ? 0 : -1} aria-current={d === today ? 'date' : undefined} aria-label={`${fmt(d, { weekday: 'long', day: 'numeric', month: 'long' })}, ${list.length} item${list.length === 1 ? '' : 's'}`}
                      onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); if (compact) onPick(d); else actions.goDay(d); }}>{dayOfMonth(d)}</button>
                    {compact && <span className="day-dots" aria-hidden>{list.slice(0, 3).map((o) => <i key={o.key} className="tone" style={tone(color(o.item))} />)}</span>}
                    {!compact && hidden[i] > 0 && (
                      <Popover align="center" className="day-pop" label={`Everything on ${fmt(d, { month: 'long', day: 'numeric' })}`}
                        trigger={<button type="button" className="more" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>{hidden[i]} more</button>}>
                        <h3>{fmt(d, { weekday: 'long', month: 'long', day: 'numeric' })}</h3>
                        <ul>{list.map((o) => <AgendaRow key={o.key} occ={o} day={d} actions={actions} />)}</ul>
                      </Popover>
                    )}
                  </div>
                );
              })}
              {!compact && <div className="month-lanes">{segs.filter((s) => s.lane < visible).map((s) => (
                <Chip key={s.occ.key} seg={s} drag={drag} actions={actions} style={{ gridColumn: `${s.col + 1} / span ${s.span}`, gridRow: s.lane + 1 }} />
              ))}</div>}
            </div>
          );
        })}
      </div>
      {compact && (
        <section className="day-list" aria-label={fmt(date, { dateStyle: 'full' })}>
          <h3>{fmt(date, { weekday: 'long', month: 'long', day: 'numeric' })}</h3>
          {onDay(occs, date).length ? <ul>{onDay(occs, date).map((o) => <AgendaRow key={o.key} occ={o} day={date} actions={actions} />)}</ul>
            : <button type="button" className="add-line" onClick={(e) => actions.create({ start: date, end: date }, e.currentTarget)}>Nothing planned. Add something</button>}
        </section>
      )}
    </div>
  );
}
