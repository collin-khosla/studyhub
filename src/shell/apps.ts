import { createElement, lazy, useState, type ComponentType } from 'react';
import type { AppId } from '@/core/preferences';

/**
 * The app registry. The dock, launcher, search, shortcuts and settings all read
 * from here, so adding an app means adding one entry (and its icon).
 */
export interface AppDef {
  id: AppId;
  name: string;
  tagline: string;
  /** Second key of the "g then _" shortcut. */
  key?: string;
  status: 'ready' | 'experimental';
  component?: Loadable;
}
type Loadable = ComponentType & { preload: () => void };
/** An app loads the first time it's opened, or earlier in the background. Once loaded it opens at once, with no spinner in between. */
const loadable = (load: () => Promise<{ default: ComponentType }>): Loadable => {
  let ready: ComponentType | undefined;
  const fetch = () => load().then((m) => { ready = m.default; return m; });
  const Later = lazy(fetch);
  const App = () => {
    const [View] = useState<ComponentType>(() => ready ?? Later);
    return createElement(View);
  };
  return Object.assign(App, { preload: () => { if (!ready) fetch().catch(() => { /* Tried again when the app is opened. */ }); } });
};
/** Fetches the other apps while nothing else is going on. */
export const preloadApps = () => {
  const idle = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 600));
  for (const app of Object.values(APPS)) idle(() => app.component?.preload());
};
export const APPS: Record<AppId, AppDef> = {
  calendar: { id: 'calendar', name: 'Calendar', tagline: 'Deadlines, events and everything in between', key: 'c', status: 'ready', component: loadable(() => import('@/apps/calendar/CalendarApp')) },
  todo: { id: 'todo', name: 'To-Do', tagline: 'What to work on, in the right order', key: 't', status: 'ready', component: loadable(() => import('@/apps/todo/TodoApp')) },
  archive: { id: 'archive', name: 'Course Archive', tagline: 'Files and links for every subject', key: 'a', status: 'ready', component: loadable(() => import('@/apps/archive/ArchiveApp')) },
  notes: { id: 'notes', name: 'MyNotes', tagline: 'Write, organize and find your notes', key: 'n', status: 'ready', component: loadable(() => import('@/apps/notes/NotesApp')) },
  focus: { id: 'focus', name: 'Focus', tagline: 'Timed study sessions, linked to your tasks', key: 'f', status: 'ready', component: loadable(() => import('@/apps/focus/FocusApp')) },
  insights: { id: 'insights', name: 'Insights', tagline: 'Workload ahead and work behind you', key: 'i', status: 'ready', component: loadable(() => import('@/apps/insights/InsightsApp')) },
  // Deliberately has no component. When it ships, add one and change the status.
  exam: { id: 'exam', name: 'Exam Line', tagline: 'Experimental. Coming in a future update', status: 'experimental' },
  settings: { id: 'settings', name: 'Settings', tagline: 'Make StudyHub yours', key: 's', status: 'ready', component: loadable(() => import('@/apps/settings/SettingsApp')) },
};
