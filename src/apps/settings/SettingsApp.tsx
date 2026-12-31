import { Bell, BookMarked, CalendarDays, ChevronLeft, Database, DoorOpen, House, Info, KeyRound, ListTodo, PanelsTopLeft, Palette, type LucideIcon } from 'lucide-react';
import { lazy, Suspense, useState, type ComponentType } from 'react';
import { setSession, useSession } from '@/core/state/session';
import { Button, cx, Spinner } from '@/ui';
import { useSize } from '../calendar/model';
import { Academics } from './Academics';
import { Data } from './Data';
import { About, Alerts, Appearance, CalendarPrefs, Entrance, HomePrefs, TodoPrefs, Workspace } from './sections';
import './settings.css';

/** Loaded only when it is opened. */
const AdminConsole = lazy(() => import('./admin/AdminConsole'));

const SECTIONS: { id: string; name: string; about: string; icon: LucideIcon; view: ComponentType; wide?: boolean }[] = [
  { id: 'appearance', name: 'Appearance', about: 'Theme, color, type and motion', icon: Palette, view: Appearance },
  { id: 'workspace', name: 'Workspace', about: 'Dock, apps and where you land', icon: PanelsTopLeft, view: Workspace },
  { id: 'home', name: 'Home screen', about: 'Your name, greeting and widgets', icon: House, view: HomePrefs },
  { id: 'entrance', name: 'Entrance', about: 'How you step into the workspace', icon: DoorOpen, view: Entrance },
  { id: 'academics', name: 'Subjects and types', about: 'Shared by every app', icon: BookMarked, view: Academics },
  { id: 'calendar', name: 'Calendar', about: 'Week, time and color', icon: CalendarDays, view: CalendarPrefs },
  { id: 'todo', name: 'To-Do', about: 'Priority, sorting and grouping', icon: ListTodo, view: TodoPrefs },
  { id: 'focus', name: 'Focus and alerts', about: 'Timer and reminders', icon: Bell, view: Alerts },
  { id: 'data', name: 'Data and backup', about: 'Export, import, storage and recovery', icon: Database, view: Data },
  { id: 'about', name: 'About', about: 'Privacy, offline use and what’s next', icon: Info, view: About },
  { id: 'admin', name: 'Creator & Admin Console', about: 'Upkeep and creator tools', icon: KeyRound, view: AdminConsole, wide: true },
];

export default function SettingsApp() {
  const { section } = useSession((s) => s.settings);
  const [host, size] = useSize<HTMLDivElement>();
  const [menu, setMenu] = useState(false);
  const narrow = size.width > 0 && size.width < 680;
  const current = SECTIONS.find((s) => s.id === section) ?? SECTIONS[0];
  const View = current.view;
  return (
    <div className={cx('settings', narrow && 'narrow')} ref={host}>
      {(!narrow || menu) && (
        <nav className="set-nav" aria-label="Settings sections"><h1>Settings</h1>
          <ul>{SECTIONS.map((s) => <li key={s.id} className={cx(s.wide && 'apart')}><button type="button" aria-current={!narrow && s.id === current.id ? 'page' : undefined} onClick={() => { setSession('settings', { section: s.id }); setMenu(false); }}><s.icon size={18} aria-hidden /><span><strong>{s.name}</strong><small>{s.about}</small></span></button></li>)}</ul>
        </nav>
      )}
      {(!narrow || !menu) && (
        <div className={cx('set-body', current.wide && 'wide')} key={current.id}>
          {narrow && <Button size="sm" variant="ghost" icon={ChevronLeft} className="set-back" onClick={() => setMenu(true)}>All settings</Button>}
          <h2 className="set-title">{current.name}</h2>
          <Suspense fallback={<Spinner />}><View /></Suspense>
        </div>
      )}
    </div>
  );
}
