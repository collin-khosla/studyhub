import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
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
  component?: LazyExoticComponent<ComponentType>;
}
export const APPS: Record<AppId, AppDef> = {
  calendar: { id: 'calendar', name: 'Calendar', tagline: 'Deadlines, events and everything in between', key: 'c', status: 'ready', component: lazy(() => import('@/apps/calendar/CalendarApp')) },
  todo: { id: 'todo', name: 'To-Do', tagline: 'What to work on, in the right order', key: 't', status: 'ready', component: lazy(() => import('@/apps/todo/TodoApp')) },
  archive: { id: 'archive', name: 'Course Archive', tagline: 'Files and links for every subject', key: 'a', status: 'ready', component: lazy(() => import('@/apps/archive/ArchiveApp')) },
  notes: { id: 'notes', name: 'MyNotes', tagline: 'Write, organize and find your notes', key: 'n', status: 'ready', component: lazy(() => import('@/apps/notes/NotesApp')) },
  focus: { id: 'focus', name: 'Focus', tagline: 'Timed study sessions, linked to your tasks', key: 'f', status: 'ready', component: lazy(() => import('@/apps/focus/FocusApp')) },
  insights: { id: 'insights', name: 'Insights', tagline: 'Workload ahead and work behind you', key: 'i', status: 'ready', component: lazy(() => import('@/apps/insights/InsightsApp')) },
  // Deliberately has no component. When it ships, add one and change the status.
  exam: { id: 'exam', name: 'Exam Line', tagline: 'Experimental. Coming in a future update', status: 'experimental' },
  settings: { id: 'settings', name: 'Settings', tagline: 'Make StudyHub yours', key: 's', status: 'ready', component: lazy(() => import('@/apps/settings/SettingsApp')) },
};
