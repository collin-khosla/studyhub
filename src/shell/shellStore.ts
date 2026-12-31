import { flushSync } from 'react-dom';
import { create } from 'zustand';
import { storageKey } from '@/core/env';
import { APP_IDS, prefs, type AppId } from '@/core/preferences';
import { nearestOccurrence } from '@/core/services/recurrence';
import { useFlags } from '@/core/state/flags';
import { useNow } from '@/core/state/now';
import { setSession, useSession } from '@/core/state/session';
import { get } from '@/core/store';
import type { ID, ISODate, Item } from '@/core/types';

export type Overlay = 'search' | 'launcher' | 'capture' | 'examline' | 'shortcuts' | null;
export interface EditorTarget { id?: ID; occurrence?: ISODate | null; draft?: Partial<Item> }

interface ShellState {
  stage: 'home' | 'workspace';
  /** App to show after entering, when something other than the landing page was asked for. */
  target: AppId | null;
  /** True once the PIN was entered (or none is set). Lasts for this tab only. */
  unlocked: boolean;
  askPin: boolean;
  entering: boolean;
  panes: AppId[];
  focused: number;
  split: number;
  overlay: Overlay;
  editor: EditorTarget | null;
  /** The item being moved to another time. */
  moving: { id: ID; occurrence: ISODate | null } | null;
  preview: ID | null;
  /** An item the calendar should open as soon as it is showing that date. */
  spotlight: { id: ID; date: ISODate } | null;
}

const ENTERED = storageKey('entered');
const flag = (v?: boolean) => {
  try {
    if (v === undefined) return sessionStorage.getItem(ENTERED) === '1';
    if (v) sessionStorage.setItem(ENTERED, '1'); else sessionStorage.removeItem(ENTERED);
  } catch { /* Private mode: the entrance simply shows again. */ }
  return !!v;
};
const readHash = (): AppId[] =>
  location.hash.replace(/^#\/?/, '').split('+').filter((a): a is AppId => APP_IDS.includes(a as AppId) && a !== 'exam').slice(0, 2);

const boot = (): Pick<ShellState, 'stage' | 'panes' | 'target' | 'unlocked'> => {
  const panes = readHash();
  const entered = flag();
  const locked = prefs().entrance.mode === 'pin' && !entered;
  // A refresh returns you to where you were. A new visit always starts at the entrance.
  if (entered && panes.length) return { stage: 'workspace', panes, target: null, unlocked: true };
  return { stage: 'home', panes: panes.length ? panes : ['calendar'], target: panes[0] ?? null, unlocked: !locked };
};

export const useShell = create<ShellState>()(() => ({
  ...boot(), askPin: false, entering: false, focused: 0, split: 0.5, overlay: null, editor: null, moving: null, preview: null, spotlight: null,
}));
const set = useShell.setState;

const writeHash = (hash: string, replace = false) => {
  if (location.hash === hash) return;
  history[replace ? 'replaceState' : 'pushState'](null, '', hash);
};
/** Fades between apps when that experiment is on. Everything else changes at once. */
const swap = (change: () => void) => {
  const fade = useFlags.getState().smoothSwitching && useShell.getState().stage === 'workspace' && 'startViewTransition' in document && document.documentElement.dataset.motion !== 'reduced';
  // Switching again before a fade has finished cuts it short, which is fine and not worth reporting.
  if (fade) document.startViewTransition(() => flushSync(change)).ready.catch(() => {}); else change();
};
const showPanes = (panes: AppId[], focused: number) => {
  swap(() => set({ panes, focused, stage: 'workspace', target: null }));
  useSession.setState({ lastApp: panes[focused] });
  writeHash(`#/${panes.join('+')}`);
};

export const landingApp = (): AppId => {
  const { landing } = prefs().workspace;
  const app = landing === 'last' ? useSession.getState().lastApp : landing;
  return app === 'exam' ? 'calendar' : app;
};

/** Leaves the home screen. With a PIN set, asks for it first and then continues to the same place. */
export function enter(target?: AppId) {
  const s = useShell.getState();
  const app = target ?? s.target ?? landingApp();
  if (!s.unlocked) return set({ target: app, askPin: true });
  flag(true);
  set({ entering: true, askPin: false });
  showPanes([app], 0);
  setTimeout(() => set({ entering: false }), 900);
}
export const unlock = () => { set({ unlocked: true, askPin: false }); enter(); };
export function goHome(lock = false) {
  set({ stage: 'home', overlay: null, target: null });
  if (lock || prefs().entrance.mode === 'pin') { flag(false); set({ unlocked: prefs().entrance.mode !== 'pin' }); }
  writeHash('#/');
}

/** Opens an app, or brings it forward if it is already on screen. */
export function openApp(app: AppId, beside = false) {
  if (app === 'exam') return set({ overlay: 'examline' });
  const s = useShell.getState();
  if (s.overlay) set({ overlay: null });
  if (s.stage === 'home') return enter(app);
  const at = s.panes.indexOf(app);
  if (at >= 0) return set({ focused: at });
  if (beside && window.innerWidth >= 900) return showPanes([s.panes[0], app], 1);
  showPanes(s.panes.map((p, i) => (i === s.focused ? app : p)), s.focused);
}
export function closePane(index: number) {
  const rest = useShell.getState().panes.filter((_, i) => i !== index);
  if (rest.length) showPanes(rest, 0);
}
export const swapPanes = () => { const s = useShell.getState(); if (s.panes.length === 2) showPanes([s.panes[1], s.panes[0]], 1 - s.focused); };
export const setOverlay = (overlay: Overlay) => set({ overlay });
export const editItem = (editor: EditorTarget | null) => set({ editor });
export const reschedule = (moving: ShellState['moving']) => set({ moving });

window.addEventListener('popstate', () => {
  const panes = readHash();
  if (panes.length && flag()) set({ stage: 'workspace', panes, focused: 0 });
  else set({ stage: 'home', overlay: null, unlocked: prefs().entrance.mode !== 'pin' || flag() });
});

/* ── Going to a specific thing, from anywhere ─────────────────────────── */
export const openNote = (noteId: ID, beside = false) => { setSession('notes', { noteId, pane: 'note' }); openApp('notes', beside); };
export const openTask = (key: string) => { setSession('todo', { selected: key }); openApp('todo'); };
export const showOnCalendar = (date: ISODate | null) => { if (date) setSession('calendar', { date }); openApp('calendar'); };
/** Goes to an item's day and opens it. A repeating item goes to its next occurrence unless one is named. */
export const showItem = (id: ID, on?: ISODate) => {
  const item = get('items', id);
  if (!item) return;
  const date = on ?? nearestOccurrence(item, useNow.getState().today)?.date ?? null;
  if (!date) return editItem({ id });
  showOnCalendar(date);
  if (useShell.getState().unlocked) set({ spotlight: { id, date } });
};
export const openResource = (id: ID) => set({ preview: id });
export const openArchive = (scope: string) => { setSession('archive', { scope }); openApp('archive'); };
export const openSettings = (section: string) => { setSession('settings', { section }); openApp('settings'); };
export const closePreview = () => set({ preview: null });
