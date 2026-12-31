import { CalendarClock, CalendarPlus, Download, FileUp, Keyboard, ListPlus, MapPin, NotebookPen, Palette as PaletteIcon, Settings, Timer, Users, X, Zap, type LucideIcon } from 'lucide-react';
import { Fragment, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { usePrefs, type AppId } from '@/core/preferences';
import { buildTasks } from '@/core/services/priority';
import { createSaved } from '@/core/services/records';
import { fold, search, type SearchHit } from '@/core/services/search';
import { useNow } from '@/core/state/now';
import { get, useData } from '@/core/store';
import { FAMILIES, modesOf, themeName } from '@/core/themes';
import { uploadAnywhere } from '@/features/create';
import { exportBackup } from '@/features/backup';
import { newAppointment, newAssignment, newEvent, newNote, newTask } from '@/features/itemActions';
import { applyTheme } from '@/features/ThemeGallery';
import { AppIcon, cx, Dialog, IconButton, toast } from '@/ui';
import { APPS } from './apps';
import { openApp, openArchive, openNote, openResource, openSettings, openTask, setOverlay, showItem, useShell } from './shellStore';

interface Row { key: string; group: string; icon: ReactNode; title: string; detail?: string; label?: string; place?: string; run: () => void }
const SECTIONS: [string, string, string][] = [
  ['appearance', 'Appearance', 'theme dark light accent color font density motion'], ['workspace', 'Workspace', 'dock pin apps landing'], ['home', 'Home screen', 'widgets'],
  ['entrance', 'Entrance', 'pin lock hold'], ['academics', 'Subjects and types', 'subject color category tag'], ['calendar', 'Calendar', 'week start time format'],
  ['todo', 'To-Do', 'sort priority size'], ['about', 'About', 'version install offline privacy'], ['admin', 'Creator & Admin Console', 'administrator diagnostics integrity password developer defaults health'], ['focus', 'Focus and alerts', 'pomodoro timer notifications'], ['data', 'Data and backup', 'export import storage delete reset trash'],
];

const appOf = (h: SearchHit): AppId => (h.table === 'notes' ? 'notes' : h.table === 'items' ? (h.isTask ? 'todo' : 'calendar') : 'archive');
const go = (h: SearchHit) => {
  if (h.table === 'notes') openNote(h.id);
  else if (h.table === 'resources') {
    const r = get('resources', h.id);
    openArchive(r?.folderId ? `folder:${r.folderId}` : r?.subjectId ? `subject:${r.subjectId}` : 'all');
    openResource(h.id);
  } else if (h.table === 'subjects') openArchive(`subject:${h.id}`);
  else if (h.table === 'folders') openArchive(`folder:${h.id}`);
  else {
    // Tasks open in To-Do. Events, and exams that are over, only exist on the calendar.
    const item = get('items', h.id);
    const task = item && h.isTask ? buildTasks([item], useData.getState().itemTypes, useNow.getState())[0] : undefined;
    if (task) openTask(task.key); else showItem(h.id);
  }
};
const Glyph = ({ icon: I }: { icon: LucideIcon }) => <span className="pal-glyph"><I size={17} aria-hidden /></span>;

const Marked = ({ text, words }: { text: string; words: string[] }) => {
  const lower = text.toLowerCase();
  const hits = words.map((w) => [lower.indexOf(w), w.length] as const).filter(([i]) => i >= 0).sort((a, b) => a[0] - b[0]);
  if (!hits.length || lower.length !== text.length) return <>{text}</>;
  const [at, len] = hits[0];
  return <>{text.slice(0, at)}<mark>{text.slice(at, at + len)}</mark>{text.slice(at + len)}</>;
};

function Palette() {
  const [q, setQ] = useState('');
  const typed = useDeferredValue(q);
  // A > in front leaves out your own work and lists only things to do and places to go.
  const commands = typed.trimStart().startsWith('>');
  const query = commands ? typed.trimStart().slice(1) : typed;
  const [active, setActive] = useState(0);
  const state = useData();
  const order = usePrefs((p) => p.workspace.appOrder);
  const listRef = useRef<HTMLDivElement>(null);
  const words = fold(query).split(/\s+/).filter(Boolean);

  const rows = useMemo<Row[]>(() => {
    const match = (text: string) => query.toLowerCase().split(/\s+/).filter(Boolean).every((w) => text.toLowerCase().includes(w));
    // The first ones are always offered. The rest wait until something is typed, so the list stays short.
    const actions: Row[] = ([
      ['New assignment', CalendarPlus, newAssignment, 'homework add create'], ['New appointment', CalendarClock, () => newAppointment(), 'dentist doctor meeting add create'], ['New event', Users, newEvent, 'add create'], ['New note', NotebookPen, () => newNote(), 'write add create'],
      ['Quick capture', Zap, () => setOverlay('capture'), 'add task'], ['Upload a resource', FileUp, uploadAnywhere, 'file pdf add'],
      ['New task', ListPlus, newTask, 'to-do add create'], ['Start or open the focus timer', Timer, () => openApp('focus'), 'pomodoro session'], ['Export a backup', Download, () => void exportBackup(), 'save download data'], ['Show keyboard shortcuts', Keyboard, () => setOverlay('shortcuts'), 'keys help'],
    ] as const).filter(([t, , , words], i) => (query.trim() || commands ? match(`${t} ${words}`) : i < 6)).map(([title, icon, run]) => ({ key: title, group: 'Actions', icon: <Glyph icon={icon} />, title, run }));
    const themes: Row[] = !query.trim() ? [] : FAMILIES.flatMap((f) => modesOf(f.id).filter((m) => m !== 'system').map((m) => ({ f, m, name: themeName(f.id, m) })))
      .filter(({ f, m, name }) => match(`theme ${f.name} ${name} ${m} mode appearance`)).map(({ f, m, name }) => ({ key: `theme-${f.id}-${m}`, group: 'Themes', icon: <Glyph icon={PaletteIcon} />, title: name, detail: f.about, run: () => applyTheme({ family: f.id, theme: m }) }));
    const apps: Row[] = order.filter((id) => match(APPS[id].name)).map((id) => ({ key: `app-${id}`, group: 'Apps', icon: <AppIcon id={id} size={28} muted={id === 'exam'} />, title: APPS[id].name, detail: APPS[id].tagline, run: () => openApp(id) }));
    const places = (limit: number): Row[] => SECTIONS.filter(([, name, words]) => match(`${name} ${words} settings`)).slice(0, limit).map(([id, name]) => ({ key: `set-${id}`, group: 'Settings', icon: <Glyph icon={Settings} />, title: name, run: () => openSettings(id) }));
    if (commands) return [...actions, ...apps, ...places(20), ...themes];
    if (!query.trim()) return [...actions, ...apps];
    const groups = new Map<AppId, Row[]>();
    for (const h of search(state, query)) {
      const app = appOf(h);
      groups.set(app, [...(groups.get(app) ?? []), { key: h.key, group: APPS[app].name, icon: <AppIcon id={app} size={28} />, title: h.title, detail: h.detail, label: h.label, place: h.table === 'items' ? state.items[h.id].location : '', run: () => go(h) }]);
    }
    const add: Row = { key: 'create', group: 'Create', icon: <Glyph icon={ListPlus} />, title: `Add task “${query.trim()}”`, run: () => void createSaved('items', { title: query.trim(), size: 'M' }).then((i) => i && toast('Task added', { action: { label: 'Open', run: () => openTask(i.id) } })) };
    return [...[...groups.values()].flat(), ...apps, ...actions, ...places(4), ...themes.slice(0, 5), add];
  }, [query, commands, state, order]);

  const at = Math.min(active, rows.length - 1);
  useEffect(() => { listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [at]);
  const run = (r: Row | undefined) => { if (!r) return; setOverlay(null); r.run(); };

  return (
    <div className="palette">
      <IconButton icon={X} label="Close search" className="pal-close" onClick={() => setOverlay(null)} />
      <input autoFocus role="combobox" aria-expanded aria-controls="palette-list" aria-activedescendant={rows[at] ? `pal-${at}` : undefined} aria-label="Search everything" placeholder="Search assignments, notes, files, subjects…" value={q} autoComplete="off"
        onChange={(e) => { setQ(e.target.value); setActive(0); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((at + 1) % rows.length); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((at - 1 + rows.length) % rows.length); }
          else if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); run(rows[at]); }
        }} />
      <div id="palette-list" role="listbox" aria-label="Results" className="pal-list" ref={listRef}>
        {rows.map((r, i) => (
          <Fragment key={r.key}>
            {r.group !== rows[i - 1]?.group && <div className="menu-label" role="presentation">{r.group}</div>}
            <div id={`pal-${i}`} role="option" aria-selected={i === at} className={cx('pal-row', i === at && 'on')} onMouseMove={() => i !== at && setActive(i)} onClick={() => run(r)}>
              {r.icon}<span className="truncate"><strong><Marked text={r.title} words={words} /></strong>{r.label && <span className="sr-only">, in {r.group}. </span>}{r.detail && <small>{r.place && <MapPin size={12} aria-label="Has a location" />}{r.detail}</small>}</span>{r.label && <span className="chip">{r.label}</span>}
            </div>
          </Fragment>
        ))}
      </div>
      <footer className="pal-foot"><span><kbd>↑</kbd> <kbd>↓</kbd> to move</span><span><kbd>↵</kbd> to open</span><span><kbd>esc</kbd> to close</span><span className="grow" /><span><kbd>&gt;</kbd> for commands only</span></footer>
    </div>
  );
}
export function SearchPaletteHost() {
  const open = useShell((s) => s.overlay === 'search');
  return <Dialog open={open} onClose={() => setOverlay(null)} title="Search everything" hideTitle width={640} className="palette-dialog"><Palette /></Dialog>;
}
