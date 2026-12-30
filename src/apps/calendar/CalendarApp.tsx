import { ChevronLeft, ChevronRight, PanelLeft, Plus } from 'lucide-react';
import { Popover as RPopover } from 'radix-ui';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { addDays, addMonths, fmt, fmtTime, monthOf, startOfMonth, startOfWeek } from '@/core/dates';
import { prefs, setPref, usePrefs } from '@/core/preferences';
import { TYPE } from '@/core/schema';
import { create } from '@/core/services/records';
import { expand, type Occurrence } from '@/core/services/recurrence';
import { useNow } from '@/core/state/now';
import { setSession, useSession } from '@/core/state/session';
import { useSubjects, useTypes } from '@/core/store';
import type { ISODate } from '@/core/types';
import { ItemDetails } from '@/features/ItemDetails';
import { isTaskType, newItem } from '@/features/itemActions';
import { useShell } from '@/shell/shellStore';
import { Button, cx, Dot, IconButton, Input, MiniMonth, SearchField, Segmented, toast, Toggle, TypeSelect } from '@/ui';
import { Agenda, SearchResults } from './Agenda';
import { MonthView } from './MonthView';
import { useSize, useVisibleItems, type CalendarActions, type Slot } from './model';
import { TimeGrid } from './TimeGrid';
import './calendar.css';

type View = 'month' | 'week' | 'day' | 'agenda';
type Anchor = HTMLElement | DOMRect;
const virtual = (a: Anchor): RefObject<{ getBoundingClientRect: () => DOMRect }> => {
  if (a instanceof DOMRect) return { current: { getBoundingClientRect: () => a } };
  const last = a.getBoundingClientRect();
  // If the element re-renders away while the popover is open, stay where it was.
  return { current: { getBoundingClientRect: () => (a.isConnected ? a.getBoundingClientRect() : last) } };
};

function QuickCreate({ slot, close }: { slot: Slot; close: () => void }) {
  const [title, setTitle] = useState('');
  const [typeId, setTypeId] = useState(slot.startTime ? TYPE.event : prefs().calendar.defaultType);
  const mode = usePrefs((p) => p.calendar.timeFormat);
  const task = isTaskType(typeId);
  const day = (d: ISODate) => fmt(d, { weekday: 'short', month: 'short', day: 'numeric' });
  const draft = {
    title: title.trim(), typeId, end: slot.end, start: slot.start === slot.end && task ? null : slot.start, size: task ? prefs().todo.defaultSize : null,
    startTime: slot.startTime ?? null, endTime: slot.endTime ?? null,
  };
  return (
    <form className="quick-create" onSubmit={(e) => { e.preventDefault(); if (!draft.title) return; create('items', draft); close(); toast(`Added “${draft.title}”`); }}>
      <Input autoFocus value={title} aria-label="Title" placeholder={task ? 'What’s due?' : 'What’s happening?'} onChange={(e) => setTitle(e.target.value)} />
      <TypeSelect label="Type" value={typeId} onChange={setTypeId} />
      <p className="muted num">{slot.start === slot.end ? `${task && !slot.startTime ? 'Due ' : ''}${day(slot.end)}` : `${day(slot.start)} to ${day(slot.end)}`}{slot.startTime && `, ${fmtTime(slot.startTime, mode)} to ${fmtTime(slot.endTime!, mode)}`}</p>
      <div><Button variant="ghost" onClick={() => { close(); newItem(draft); }}>More options</Button><Button variant="primary" type="submit" disabled={!draft.title}>Add</Button></div>
    </form>
  );
}

function Side({ date, onDate, query, setQuery }: { date: ISODate; onDate: (d: ISODate) => void; query: string; setQuery: (q: string) => void }) {
  const subjects = useSubjects();
  const types = useTypes();
  const hidden = useSession((s) => s.calendar.hidden);
  const showDone = usePrefs((p) => p.calendar.showDone);
  const items = useVisibleItems();
  const [month, setMonth] = useState(date);
  const busy = useMemo(() => new Set(expand(items, addDays(startOfMonth(month), -7), addDays(startOfMonth(month), 42)).map((o) => o.end)), [items, month]);
  const flip = (id: string) => setSession('calendar', { hidden: hidden.includes(id) ? hidden.filter((h) => h !== id) : [...hidden, id] });
  const row = (id: string, name: string, color: string | null) => (
    <li key={id}><button type="button" role="switch" aria-checked={!hidden.includes(id)} className="filter-row" onClick={() => flip(id)}><Dot color={color} /><span className="truncate">{name}</span></button></li>
  );
  return (
    <aside className="cal-side" aria-label="Calendar filters">
      <SearchField label="Search calendar" value={query} onChange={setQuery} />
      <MiniMonth value={date} onSelect={onDate} busy={busy} onMonth={setMonth} />
      <section><header><h2>Subjects</h2>{!!hidden.length && <button type="button" className="link-btn" onClick={() => setSession('calendar', { hidden: [] })}>Show all</button>}</header>
        <ul>{subjects.map((s) => row(s.id, s.name, s.color))}{row('none', 'No subject', null)}</ul></section>
      <section><header><h2>Types</h2></header><ul>{types.map((t) => row(t.id, t.name, t.color))}</ul></section>
      <label className="side-toggle"><span>Show completed</span><Toggle checked={showDone} onChange={(v) => setPref('calendar', { showDone: v })} label="Show completed" /></label>
    </aside>
  );
}

export default function CalendarApp() {
  const { today } = useNow();
  const session = useSession((s) => s.calendar);
  const fallback = usePrefs((p) => p.calendar.view);
  const weekStart = usePrefs((p) => p.calendar.weekStart);
  const view: View = session.view ?? fallback;
  const date = session.date ?? today;
  const [query, setQuery] = useState('');
  const [host, size] = useSize<HTMLDivElement>();
  const narrow = size.width > 0 && size.width < 640;
  const roomy = size.width >= 940;
  const [sideOpen, setSideOpen] = useState(false);
  const side = roomy ? session.side : sideOpen;
  const [detail, setDetail] = useState<{ occ: Occurrence; at: Anchor } | null>(null);
  const [slot, setSlot] = useState<{ slot: Slot; at: Anchor } | null>(null);
  const detailRef = useMemo(() => (detail ? virtual(detail.at) : undefined), [detail]);
  const slotRef = useMemo(() => (slot ? virtual(slot.at) : undefined), [slot]);

  const go = (d: ISODate) => setSession('calendar', { date: d });
  const setView = (v: View) => setSession('calendar', { view: v });
  const step = (n: number) => go(view === 'month' ? addMonths(date, n) : view === 'agenda' ? addDays(date, n * 30) : addDays(date, n * (view === 'day' ? 1 : narrow ? 3 : 7)));
  const actions: CalendarActions = {
    open: (occ, at) => { setSlot(null); setDetail({ occ, at }); },
    // Clicking away from an open popover should only close it, not start something new.
    create: (s, at) => { if (detail || slot) { setDetail(null); setSlot(null); } else setSlot({ slot: s, at }); },
    goDay: (d) => setSession('calendar', { date: d, view: 'day' }),
  };

  const keys = useRef({ step, go, setView, today });
  useEffect(() => { keys.current = { step, go, setView, today }; });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useShell.getState();
      const t = e.target as HTMLElement;
      if (!prefs().workspace.singleKeys || s.panes[s.focused] !== 'calendar' || e.metaKey || e.ctrlKey || e.altKey || t.closest('input, textarea, select, [contenteditable], [role=dialog], [role=menu], [role=listbox], [role=radiogroup], [role=group], .mini, .dock')) return;
      const k = keys.current;
      const run = { t: () => k.go(k.today), m: () => k.setView('month'), w: () => k.setView('week'), d: () => k.setView('day'), a: () => k.setView('agenda'), ArrowLeft: () => k.step(-1), ArrowRight: () => k.step(1) }[e.key];
      if (run && !document.body.dataset.goto) { e.preventDefault(); run(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const weekFrom = startOfWeek(date, weekStart);
  const weekTo = addDays(weekFrom, 6);
  const title = view === 'day' ? fmt(date, { month: 'long', day: 'numeric', year: 'numeric' })
    : view === 'week' && !narrow && monthOf(weekFrom) !== monthOf(weekTo) ? `${fmt(weekFrom, { month: 'short', ...(weekFrom.slice(0, 4) !== weekTo.slice(0, 4) && { year: 'numeric' }) })} – ${fmt(weekTo, { month: 'short', year: 'numeric' })}` : fmt(date, { month: 'long', year: 'numeric' });

  return (
    <>
    <div className={cx('cal', side && 'has-side', !roomy && 'overlay-side')} ref={host}>
      {side && <><Side date={date} onDate={(d) => { go(d); if (!roomy) setSideOpen(false); }} query={query} setQuery={setQuery} />{!roomy && <button type="button" className="side-scrim" aria-label="Close filters" onClick={() => setSideOpen(false)} />}</>}
      <div className="cal-main">
        <header className="app-head">
          <IconButton icon={PanelLeft} label={side ? 'Hide filters' : 'Show filters'} aria-expanded={side} onClick={() => (roomy ? setSession('calendar', { side: !side }) : setSideOpen(!side))} />
          <h1 aria-live="polite">{query ? 'Search results' : title}</h1>
          <div className="cal-nav"><IconButton icon={ChevronLeft} label="Previous" keys="←" onClick={() => step(-1)} /><Button size="sm" onClick={() => go(today)}>Today</Button><IconButton icon={ChevronRight} label="Next" keys="→" onClick={() => step(1)} /></div>
          <Segmented label="Calendar view" value={view} onChange={setView} options={[{ value: 'month', label: 'Month' }, { value: 'week', label: narrow ? '3 days' : 'Week' }, { value: 'day', label: 'Day' }, { value: 'agenda', label: 'Agenda' }]} />
          <IconButton icon={Plus} label="Add to calendar" className="cal-add" onClick={() => newItem({ typeId: prefs().calendar.defaultType, end: date < today ? today : date })} />
        </header>
        <div className="cal-view" key={query ? 'search' : view}>
          {query ? <SearchResults query={query} actions={actions} />
            : view === 'month' ? <MonthView date={date} actions={actions} compact={narrow} onPick={go} />
            : view === 'agenda' ? <Agenda date={date} actions={actions} />
            : <TimeGrid date={date} days={view === 'day' ? 1 : narrow ? 3 : 7} actions={actions} />}
        </div>
      </div>
    </div>
      <RPopover.Root open={!!detail} onOpenChange={(o) => !o && setDetail(null)}>
        <RPopover.Anchor virtualRef={detailRef as RefObject<HTMLElement>} />
        <RPopover.Portal><RPopover.Content className="pop detail-pop" side="right" align="start" sideOffset={8} collisionPadding={12} aria-label={detail?.occ.item.title} onOpenAutoFocus={(e) => e.preventDefault()}>
          {detail && <ItemDetails id={detail.occ.item.id} occurrence={detail.occ.item.repeat ? detail.occ.date : null} from="calendar" onClose={() => setDetail(null)} />}
        </RPopover.Content></RPopover.Portal>
      </RPopover.Root>
      <RPopover.Root open={!!slot} onOpenChange={(o) => !o && setSlot(null)}>
        <RPopover.Anchor virtualRef={slotRef as RefObject<HTMLElement>} />
        <RPopover.Portal><RPopover.Content className="pop create-pop" side="right" align="start" sideOffset={8} collisionPadding={12} aria-label="Quick add">
          {slot && <QuickCreate slot={slot.slot} close={() => setSlot(null)} />}
        </RPopover.Content></RPopover.Portal>
      </RPopover.Root>
    </>
  );
}
