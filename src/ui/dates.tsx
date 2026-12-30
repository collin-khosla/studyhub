import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { addDays, addMonths, dayOfMonth, fmt, fmtTime, fromMinutes, monthOf, parseTime, range, startOfMonth, startOfWeek, toMinutes } from '@/core/dates';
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

const HALF_HOURS = Array.from({ length: 48 }, (_, i) => fromMinutes(i * 30));
/** Accepts anything reasonable ("5", "5:30pm", "17:30") and offers half-hour steps, by mouse or with the arrow keys. */
export function TimeField({ value, onChange, id, placeholder = 'Any time', label }: { value: TimeHM | null; onChange: (t: TimeHM | null) => void; id?: string; placeholder?: string; label?: string }) {
  const mode = usePrefs((p) => p.calendar.timeFormat);
  const [text, setText] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const typed = text === null ? value : parseTime(text);
  const at = typed ? HALF_HOURS.indexOf(typed) : -1;
  const save = () => {
    if (text !== null) {
      const t = text.trim() ? parseTime(text) : null;
      if (t || !text.trim()) onChange(t);
    }
    setText(null);
    setOpen(false);
  };
  /** The next half hour from whatever is in the field, so 5:10 goes to 5:30 or 5:00. An empty field starts at 3 PM. */
  const step = (by: 1 | -1) => {
    const from = typed ? toMinutes(typed) / 30 : null;
    const to = from === null ? 30 : by > 0 ? Math.floor(from) + 1 : Math.ceil(from) - 1;
    setText(fmtTime(HALF_HOURS[(to + 48) % 48], mode));
    setOpen(true);
  };
  useEffect(() => {
    if (open) listRef.current?.children[at < 0 ? 30 : at]?.scrollIntoView({ block: 'center' });
  }, [open, at]);
  return (
    <div className="time-field" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) save(); }}>
      <input id={id} aria-label={label} role="combobox" aria-expanded={open} aria-controls={open ? listId : undefined} aria-activedescendant={open && at >= 0 ? `${listId}-${at}` : undefined} className="input" placeholder={placeholder} autoComplete="off" value={text ?? (value ? fmtTime(value, mode) : '')} onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
        onChange={(e) => setText(e.target.value)} onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); step(e.key === 'ArrowDown' ? 1 : -1); }
          if (e.key === 'Enter') { e.preventDefault(); save(); }
          if (e.key === 'Escape' && open) { e.stopPropagation(); setText(null); setOpen(false); }
        }} />
      {value && !open && <button type="button" className="icon-btn sm" aria-label="Clear time" onClick={() => onChange(null)}><X size={14} aria-hidden /></button>}
      {open && (
        // Not a stop of its own: browsers let Tab enter a scrolling box, and leaving this one would skip the rest of the form.
        <div className="menu time-list" ref={listRef} id={listId} role="listbox" aria-label="Times" tabIndex={-1} onMouseDown={(e) => e.preventDefault()}>
          {HALF_HOURS.map((t, i) => (
            <div key={t} id={`${listId}-${i}`} role="option" aria-selected={i === at} className="menu-item num" onClick={() => { setText(null); onChange(t); setOpen(false); }}>{fmtTime(t, mode)}</div>
          ))}
        </div>
      )}
    </div>
  );
}
