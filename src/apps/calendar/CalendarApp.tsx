import { ChevronDown, ChevronLeft, ChevronRight, PanelLeft, Plus } from 'lucide-react';
import { Popover as RPopover } from 'radix-ui';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { addDays, addMonths, fmt, fmtTime, monthOf, startOfMonth, startOfWeek } from '@/core/dates';
import { prefs, setPref, usePrefs } from '@/core/preferences';
import { MAX_LOCATION, TYPE } from '@/core/schema';
import { createSaved } from '@/core/services/records';
import { expand, occurrencesOf, type Occurrence } from '@/core/services/recurrence';
import { clashes, endAfter, lengthOf } from '@/core/services/schedule';
import { useNow } from '@/core/state/now';
import { setSession, useSession } from '@/core/state/session';
import { get, useData, useItems, useSubjects, useTypes } from '@/core/store';
import type { ISODate, ItemType } from '@/core/types';
import { ItemDetails } from '@/features/ItemDetails';
import { ClashNote, LengthField } from '@/features/ItemEditor';
import { isScheduled, isTaskType, newItem } from '@/features/itemActions';
import { useShell } from '@/shell/shellStore';
import { Button, cx, Dialog, Dot, Field, IconButton, Input, MiniMonth, Popover, SearchField, Segmented, TimeField, toast, Toggle, TypeGlyph, TypeSelect } from '@/ui';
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
/** Agenda rows run the full width of the page and leave no room beside them, so theirs opens underneath. */
const sideOf = (a?: Anchor) => (a instanceof HTMLElement && a.getBoundingClientRect().width > 420 ? 'bottom' : 'right');

function QuickCreate({ slot, close }: { slot: Slot; close: () => void }) {
  const [title, setTitle] = useState('');
  const [typeId, setTypeId] = useState(slot.startTime ? TYPE.event : prefs().calendar.defaultType);
  const [location, setLocation] = useState('');
  const [time, setTime] = useState(slot.startTime ?? null);
  const [length, setLength] = useState(() => lengthOf({ start: slot.start, end: slot.end, startTime: slot.startTime ?? null, endTime: slot.endTime ?? null }));
  const items = useItems(), types = useData((s) => s.itemTypes);
  const mode = usePrefs((p) => p.calendar.timeFormat);
  const task = isTaskType(typeId);
  const placed = isScheduled(typeId);
  const day = (d: ISODate) => fmt(d, { weekday: 'short', month: 'short', day: 'numeric' });
  const oneDay = slot.start === slot.end;
  // Appointments have a time and a length. Anything else keeps whatever was swept out on the grid.
  const usual = typeId === TYPE.appointment ? prefs().calendar.appointmentLength : null;
  const lasts = length ?? usual;
  const timed = placed && oneDay
    ? { start: slot.start, startTime: time, ...(time && lasts ? endAfter(slot.start, time, lasts) : { end: slot.end, endTime: null }) }
    : { start: oneDay && task ? null : slot.start, end: slot.end, startTime: slot.startTime ?? null, endTime: slot.endTime ?? null };
  const draft = { title: title.trim(), typeId, ...timed, size: task ? prefs().todo.defaultSize : null, location: placed ? location : '' };
  const found = placed ? clashes(items, types, timed) : [];
  const add = async () => { if (draft.title && (await createSaved('items', draft))) { close(); toast(`Added “${draft.title}”`); } };
  return (
    <form className="quick-create" onSubmit={(e) => { e.preventDefault(); void add(); }}>
      <Input autoFocus value={title} aria-label="Title" placeholder={task ? 'What’s due?' : 'What’s happening?'} onChange={(e) => setTitle(e.target.value)} />
      <TypeSelect label="Type" value={typeId} onChange={setTypeId} />
      {placed && oneDay && <div className="pair"><Field label="Time">{(id) => <TimeField id={id} value={time} placeholder="All day" onChange={setTime} />}</Field>{time && <LengthField value={lasts} onChange={setLength} />}</div>}
      {placed && <Input value={location} aria-label="Location" placeholder="Location (optional)" maxLength={MAX_LOCATION} onChange={(e) => setLocation(e.target.value)} />}
      <p className="muted num">{oneDay ? `${task && !timed.startTime ? 'Due ' : ''}${day(slot.start)}` : `${day(slot.start)} to ${day(slot.end)}`}{timed.startTime && `, ${fmtTime(timed.startTime, mode)}${timed.endTime ? ` to ${fmtTime(timed.endTime, mode)}` : ''}`}</p>
      <ClashNote found={found} />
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
  /** Shows one and hides the rest of its list. A second press brings the others back. */
  const only = (id: string, list: string[]) => {
    const others = list.filter((x) => x !== id), alone = !hidden.includes(id) && others.every((x) => hidden.includes(x));
    setSession('calendar', { hidden: [...hidden.filter((h) => !list.includes(h)), ...(alone ? [] : others)] });
  };
  const row = (id: string, name: string, list: string[], color: string | null, type?: ItemType) => (
    <li key={id} className="filter-line"><button type="button" role="switch" aria-checked={!hidden.includes(id)} className="filter-row" onClick={() => flip(id)}>{type ? <TypeGlyph type={type} /> : <Dot color={color} />}<span className="truncate">{name}</span></button>
      <button type="button" className="only" aria-label={`Only show ${name}`} onClick={() => only(id, list)}>Only</button></li>
  );
  const subjectIds = [...subjects.map((s) => s.id), 'none'], typeIds = types.map((t) => t.id);
  return (
    <aside className="cal-side" aria-label="Calendar filters">
      <SearchField label="Search calendar" value={query} onChange={setQuery} />
      <MiniMonth value={date} onSelect={onDate} busy={busy} onMonth={setMonth} />
      <section><header><h2>Subjects</h2>{!!hidden.length && <button type="button" className="link-btn" onClick={() => setSession('calendar', { hidden: [] })}>Show all</button>}</header>
        <ul>{subjects.map((s) => row(s.id, s.name, subjectIds, s.color))}{row('none', 'No subject', subjectIds, null)}</ul></section>
      <section><header><h2>Types</h2></header><ul>{types.map((t) => row(t.id, t.name, typeIds, t.color, t))}</ul></section>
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
  const [picking, setPicking] = useState(false);
  const known = useData((s) => session.hidden.filter((id) => id === 'none' || s.subjects[id]?.deletedAt === null || s.itemTypes[id]?.deletedAt === null).length);
  const [host, size] = useSize<HTMLDivElement>();
  const narrow = size.width > 0 && size.width < 640;
  const roomy = size.width >= 940;
  const [sideOpen, setSideOpen] = useState(false);
  const side = roomy ? session.side : sideOpen;
  const [detail, setDetail] = useState<{ occ: Occurrence; at: Anchor } | null>(null);
  const [slot, setSlot] = useState<{ slot: Slot; at: Anchor } | null>(null);
  // Each opening is a new popover. Reusing one that is still fading out closes it again at once.
  const [opening, setOpening] = useState(0);
  const show = (d: { occ: Occurrence; at: Anchor }) => { setSlot(null); setOpening((n) => n + 1); setDetail(d); };
  const detailRef = useMemo(() => (detail ? virtual(detail.at) : undefined), [detail]);
  const slotRef = useMemo(() => (slot ? virtual(slot.at) : undefined), [slot]);

  const go = (d: ISODate) => setSession('calendar', { date: d });
  const setView = (v: View) => setSession('calendar', { view: v });
  const step = (n: number) => go(view === 'month' ? addMonths(date, n) : view === 'agenda' ? addDays(date, n * 30) : addDays(date, n * (view === 'day' ? 1 : narrow ? 3 : 7)));
  const actions: CalendarActions = {
    open: (occ, at) => show({ occ, at }),
    // Clicking away from an open popover should only close it, not start something new.
    create: (s, at) => { if (detail || slot) { setDetail(null); setSlot(null); } else { setOpening((n) => n + 1); setSlot({ slot: s, at }); } },
    goDay: (d) => setSession('calendar', { date: d, view: 'day' }),
  };

  // Arriving from search, Home or a notice: open the item itself, beside where it is drawn.
  const spotlight = useShell((s) => s.spotlight);
  useEffect(() => {
    if (!spotlight || !size.width) return;
    const t = setTimeout(() => {
      useShell.setState({ spotlight: null });
      const item = get('items', spotlight.id);
      const occ = item && occurrencesOf(item, spotlight.date, spotlight.date)[0];
      if (!occ) return;
      const box = host.current!;
      const el = box.querySelector<HTMLElement>(`[data-occ="${occ.key}"]`) ?? box.querySelector<HTMLElement>(`[data-day="${spotlight.date}"]`);
      el?.scrollIntoView({ block: 'nearest' });
      const r = box.getBoundingClientRect();
      show({ occ, at: el ?? new DOMRect(r.left + r.width / 2 - 190, r.top + 90, 1, 1) });
    }, 60);
    return () => clearTimeout(t);
  }, [spotlight, size.width, host]);
  const details = detail && <ItemDetails id={detail.occ.item.id} occurrence={detail.occ.item.repeat ? detail.occ.date : null} from="calendar" onClose={() => setDetail(null)} />;
  const backTo = (at?: Anchor) => (e: Event) => { e.preventDefault(); if (document.activeElement === document.body && at instanceof HTMLElement && at.isConnected) at.focus(); };
  const lastAt = useRef<Anchor>(undefined);
  useEffect(() => { lastAt.current = detail?.at ?? slot?.at ?? lastAt.current; }, [detail, slot]);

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
          <h1 aria-live="polite">{query ? 'Search results' : (
            <Popover open={picking} onOpenChange={setPicking} className="date-pop" label="Go to a date" trigger={<button type="button" className="title-btn" title="Go to a date">{title}<ChevronDown size={17} aria-hidden /></button>}>
              <MiniMonth value={date} onSelect={(d) => { go(d); setPicking(false); }} />
              <div className="date-quick"><Button size="sm" onClick={() => { go(today); setPicking(false); }}>Today</Button><Button size="sm" onClick={() => go(addMonths(date, -12))}>A year back</Button><Button size="sm" onClick={() => go(addMonths(date, 12))}>A year on</Button></div>
            </Popover>
          )}</h1>
          <div className="cal-nav"><IconButton icon={ChevronLeft} label="Previous" keys="←" onClick={() => step(-1)} /><Button size="sm" onClick={() => go(today)}>Today</Button><IconButton icon={ChevronRight} label="Next" keys="→" onClick={() => step(1)} /></div>
          {known > 0 && <span className="cal-hidden">{known} hidden <button type="button" className="link-btn" onClick={() => setSession('calendar', { hidden: [] })}>Show all</button></span>}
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
      {/* A phone has no room beside a row, so both open as sheets there. */}
      {narrow && <Dialog open={!!detail} onClose={() => setDetail(null)} title={detail?.occ.item.title ?? ''} hideTitle closer width={420}><div className="dialog-body detail-sheet">{details}</div></Dialog>}
      {narrow && <Dialog open={!!slot} onClose={() => setSlot(null)} title="Quick add" width={420}><div className="dialog-body create-sheet">{slot && <QuickCreate slot={slot.slot} close={() => setSlot(null)} />}</div></Dialog>}
      <RPopover.Root key={`detail-${opening}`} open={!!detail && !narrow} onOpenChange={(o) => !o && setDetail(null)}>
        <RPopover.Anchor virtualRef={detailRef as RefObject<HTMLElement>} />
        <RPopover.Portal><RPopover.Content className="pop detail-pop" side={sideOf(detail?.at)} align="start" sideOffset={8} collisionPadding={12} aria-label={detail?.occ.item.title} onOpenAutoFocus={(e) => { e.preventDefault(); (e.target as HTMLElement).focus(); }} onCloseAutoFocus={(e) => backTo(lastAt.current)(e)}>
          {details}
        </RPopover.Content></RPopover.Portal>
      </RPopover.Root>
      <RPopover.Root key={`slot-${opening}`} open={!!slot && !narrow} onOpenChange={(o) => !o && setSlot(null)}>
        <RPopover.Anchor virtualRef={slotRef as RefObject<HTMLElement>} />
        <RPopover.Portal><RPopover.Content className="pop create-pop" side="right" align="start" sideOffset={8} collisionPadding={12} aria-label="Quick add" onCloseAutoFocus={(e) => backTo(lastAt.current)(e)}>
          {slot && <QuickCreate slot={slot.slot} close={() => setSlot(null)} />}
        </RPopover.Content></RPopover.Portal>
      </RPopover.Root>
    </>
  );
}
