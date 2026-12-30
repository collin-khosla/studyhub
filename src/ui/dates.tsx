import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { addDays, addMonths, dayOfMonth, fmt, fmtTime, fromMinutes, monthOf, parseTime, range, startOfMonth, startOfWeek } from '@/core/dates';
import { usePrefs } from '@/core/preferences';
import type { ISODate, TimeHM } from '@/core/types';
import { useNow } from '@/core/state/now';
import { Button, cx, IconButton } from './controls';
import { Popover } from './overlay';

export function MiniMonth({ value, onSelect, busy, onMonth }: { value: ISODate | null; onSelect: (d: ISODate) => void; busy?: Set<ISODate>; onMonth?: (d: ISODate) => void }) {
  const { today } = useNow();
  const weekStart = usePrefs((p) => p.calendar.weekStart);
  const [cursor, setCursor] = useState(value ?? today);
  const [last, setLast] = useState(value);
  if (value !== last) { setLast(value); if (value) setCursor(value); }
  const grid = useRef<HTMLDivElement>(null);
  const refocus = useRef(false);
  const days = useMemo(() => range(startOfWeek(startOfMonth(cursor), weekStart), 42), [cursor, weekStart]);
  const move = (d: ISODate) => { setCursor(d); onMonth?.(d); };

  useEffect(() => {
    if (refocus.current) grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
    refocus.current = false;
  }, [cursor]);
  const onKeyDown = (e: KeyboardEvent) => {
    const step: Record<string, () => ISODate> = {
      ArrowLeft: () => addDays(cursor, -1), ArrowRight: () => addDays(cursor, 1), ArrowUp: () => addDays(cursor, -7), ArrowDown: () => addDays(cursor, 7),
      PageUp: () => addMonths(cursor, -1), PageDown: () => addMonths(cursor, 1), Home: () => startOfWeek(cursor, weekStart), End: () => addDays(startOfWeek(cursor, weekStart), 6),
    };
    if (!step[e.key]) return;
    e.preventDefault();
    refocus.current = true;
    move(step[e.key]());
  };
  return (
    <div className="mini">
      <div className="mini-head">
        <strong aria-live="polite">{fmt(cursor, { month: 'long', year: 'numeric' })}</strong>
        <IconButton small icon={ChevronLeft} label="Previous month" onClick={() => move(addMonths(cursor, -1))} />
        <IconButton small icon={ChevronRight} label="Next month" onClick={() => move(addMonths(cursor, 1))} />
      </div>
      <div className="mini-grid" ref={grid} onKeyDown={onKeyDown}>
        {days.slice(0, 7).map((d) => <span key={d} aria-hidden>{fmt(d, { weekday: 'narrow' })}</span>)}
        {days.map((d) => (
          <button key={d} type="button" tabIndex={d === cursor ? 0 : -1} aria-pressed={d === value} aria-current={d === today ? 'date' : undefined}
            aria-label={`${fmt(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}${busy?.has(d) ? ', has items' : ''}`}
            className={cx('mini-day', monthOf(d) !== monthOf(cursor) && 'out', d === today && 'today', busy?.has(d) && 'busy')} onClick={() => onSelect(d)}>
            {dayOfMonth(d)}
          </button>
        ))}
      </div>
    </div>
  );
}

export function DateField({ value, onChange, id, placeholder = 'No date', clearable = true, label }: { value: ISODate | null; onChange: (d: ISODate | null) => void; id?: string; placeholder?: string; clearable?: boolean; label?: string }) {
  const [open, setOpen] = useState(false);
  const { today } = useNow();
  const pick = (d: ISODate | null) => { onChange(d); setOpen(false); };
  const shown = value ? fmt(value, { weekday: 'short', month: 'short', day: 'numeric', ...(value.slice(0, 4) !== today.slice(0, 4) && { year: 'numeric' }) }) : placeholder;
  return (
    <Popover open={open} onOpenChange={setOpen} className="date-pop" label="Choose a date"
      trigger={
        <button type="button" id={id} aria-label={label ? `${label}: ${shown}` : undefined} className="input input-btn" data-placeholder={value ? undefined : ''}>
          <CalendarDays size={16} aria-hidden /><span className="truncate num">{shown}</span>
        </button>
      }>
      <MiniMonth value={value} onSelect={pick} />
      <div className="date-quick">
        <Button size="sm" onClick={() => pick(today)}>Today</Button>
        <Button size="sm" onClick={() => pick(addDays(today, 1))}>Tomorrow</Button>
        <Button size="sm" onClick={() => pick(addDays(today, 7))}>In a week</Button>
        {clearable && value && <Button size="sm" variant="ghost" onClick={() => pick(null)}>Clear</Button>}
      </div>
    </Popover>
  );
}

/** Accepts anything reasonable ("5", "5:30pm", "17:30") and offers half-hour steps. */
export function TimeField({ value, onChange, id, placeholder = 'Any time', label }: { value: TimeHM | null; onChange: (t: TimeHM | null) => void; id?: string; placeholder?: string; label?: string }) {
  const mode = usePrefs((p) => p.calendar.timeFormat);
  const [text, setText] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const options = useMemo(() => Array.from({ length: 48 }, (_, i) => fromMinutes(i * 30)), []);
  const save = () => {
    if (text !== null) {
      const t = text.trim() ? parseTime(text) : null;
      if (t || !text.trim()) onChange(t);
    }
    setText(null);
    setOpen(false);
  };
  useEffect(() => {
    if (open) listRef.current?.querySelector(`[data-t="${(value ?? '15:00').slice(0, 2)}:00"]`)?.scrollIntoView({ block: 'center' });
  }, [open, value]);
  return (
    <div className="time-field" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) save(); }}>
      <input id={id} aria-label={label} className="input" placeholder={placeholder} autoComplete="off" value={text ?? (value ? fmtTime(value, mode) : '')} onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
        onChange={(e) => setText(e.target.value)} onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); save(); }
          if (e.key === 'Escape' && open) { e.stopPropagation(); setText(null); setOpen(false); }
        }} />
      {value && !open && <button type="button" className="icon-btn sm" aria-label="Clear time" onClick={() => onChange(null)}><X size={14} aria-hidden /></button>}
      {open && (
        <div className="menu time-list" ref={listRef} aria-hidden>
          {options.map((t) => (
            <button key={t} type="button" tabIndex={-1} data-t={t} className="menu-item num" onMouseDown={(e) => { e.preventDefault(); setText(null); onChange(t); setOpen(false); }}>{fmtTime(t, mode)}</button>
          ))}
        </div>
      )}
    </div>
  );
}
