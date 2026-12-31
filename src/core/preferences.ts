import { create } from 'zustand';
import site from '../config/site-defaults.json';
import { storageKey } from './env';
import type { TaskSort, Weighting } from './services/priority';
import { FAMILY_IDS, type FamilyId, type Mode } from './themes';
import type { Size } from './types';

/**
 * Lightweight preferences live in localStorage so the theme is known before the
 * first paint. Everything substantial lives in IndexedDB.
 */
export const APP_IDS = ['calendar', 'todo', 'archive', 'notes', 'focus', 'insights', 'exam', 'settings'] as const;
export type AppId = (typeof APP_IDS)[number];
export const WIDGET_IDS = ['today', 'progress', 'fortnight', 'next', 'focus', 'recent', 'notes'] as const;
export type WidgetId = (typeof WIDGET_IDS)[number];

export interface Preferences {
  profile: { name: string };
  appearance: {
    family: FamilyId;
    /** Light, dark, or whichever the system is using. */
    theme: Mode;
    /** Whether the accent is the theme's own or the one chosen below. */
    accentMode: 'theme' | 'custom';
    accent: string;
    contrast: 'system' | 'standard' | 'high';
    density: 'compact' | 'cozy' | 'roomy';
    font: 'schibsted' | 'atkinson' | 'lexend' | 'system';
    noteFont: 'sans' | 'serif' | 'mono';
    textScale: number;
    motion: 'system' | 'full' | 'reduced';
    backdrop: 'plain' | 'grid' | 'dots' | 'ruled';
  };
  workspace: {
    dock: 'left' | 'bottom' | 'right';
    dockSize: 'small' | 'medium' | 'large';
    dockLabels: boolean;
    appOrder: AppId[];
    pinned: AppId[];
    landing: AppId | 'last';
    showClock: boolean;
    singleKeys: boolean;
  };
  home: { widgets: { id: WidgetId; on: boolean }[]; affirmation: boolean; /** First-run setup is finished. */ welcomed: boolean };
  calendar: {
    weekStart: number;
    view: 'month' | 'week' | 'day' | 'agenda';
    timeFormat: '12' | '24';
    colorBy: 'subject' | 'type';
    weekNumbers: boolean;
    showDone: boolean;
    dayStart: number;
    defaultType: string;
    /** Minutes a new appointment lasts until told otherwise. */
    appointmentLength: number;
  };
  todo: {
    sort: TaskSort;
    group: 'time' | 'subject' | 'type' | 'none';
    weighting: Weighting;
    showDone: boolean;
    defaultSize: Size;
  };
  entrance: {
    mode: 'button' | 'anywhere' | 'hold' | 'pin';
    animation: 'unfold' | 'fade' | 'none';
    pin: { salt: string; hash: string } | null;
  };
  focus: { work: number; short: number; long: number; rounds: number; autoStart: boolean; chime: boolean };
  notifications: { system: boolean; lead: number; backup: boolean };
}

const hour12 = (() => {
  try { return new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12 !== false; } catch { return true; }
})();
const firstDay = (() => {
  try {
    const l = new Intl.Locale(navigator.language) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
    return (l.getWeekInfo?.() ?? l.weekInfo)?.firstDay ?? 7;
  } catch { return 7; }
})();

/** How StudyHub is set up as built. `defaults()` is what new and reset preferences actually start from. */
export const DEFAULTS: Preferences = {
  profile: { name: '' },
  appearance: { family: 'paper', theme: 'system', accentMode: 'theme', accent: '#2F55D4', contrast: 'system', density: 'cozy', font: 'schibsted', noteFont: 'sans', textScale: 1, motion: 'system', backdrop: 'plain' },
  workspace: {
    dock: 'left', dockSize: 'medium', dockLabels: false, appOrder: [...APP_IDS],
    pinned: ['calendar', 'todo', 'archive', 'notes', 'focus', 'exam', 'settings'], landing: 'calendar', showClock: true, singleKeys: true,
  },
  home: { widgets: WIDGET_IDS.map((id) => ({ id, on: id !== 'notes' })), affirmation: true, welcomed: false },
  calendar: { weekStart: [0, 1, 6].includes(firstDay % 7) ? firstDay % 7 : 0, view: 'month', timeFormat: hour12 ? '12' : '24', colorBy: 'subject', weekNumbers: false, showDone: true, dayStart: 7, defaultType: 'type-assignment', appointmentLength: 30 },
  todo: { sort: 'smart', group: 'time', weighting: 'balanced', showDone: false, defaultSize: 'M' },
  entrance: { mode: 'button', animation: 'unfold', pin: null },
  focus: { work: 25, short: 5, long: 15, rounds: 4, autoStart: false, chime: true },
  notifications: { system: false, lead: 10, backup: true },
};

const CHOICES: Record<string, readonly unknown[]> = {
  'appearance.family': FAMILY_IDS, 'appearance.accentMode': ['theme', 'custom'], 'appearance.contrast': ['system', 'standard', 'high'],
  'appearance.theme': ['light', 'dark', 'system'], 'appearance.density': ['compact', 'cozy', 'roomy'],
  'appearance.font': ['schibsted', 'atkinson', 'lexend', 'system'], 'appearance.noteFont': ['sans', 'serif', 'mono'],
  'appearance.motion': ['system', 'full', 'reduced'], 'appearance.backdrop': ['plain', 'grid', 'dots', 'ruled'],
  'workspace.dock': ['left', 'bottom', 'right'], 'workspace.dockSize': ['small', 'medium', 'large'], 'workspace.landing': [...APP_IDS.filter((a) => a !== 'exam'), 'last'],
  'calendar.view': ['month', 'week', 'day', 'agenda'], 'calendar.timeFormat': ['12', '24'], 'calendar.colorBy': ['subject', 'type'], 'calendar.weekStart': [0, 1, 6],
  'todo.sort': ['smart', 'due', 'size', 'title', 'created'], 'todo.group': ['time', 'subject', 'type', 'none'], 'todo.weighting': ['deadline', 'balanced', 'workload'], 'todo.defaultSize': ['S', 'M', 'L'],
  'entrance.mode': ['button', 'anywhere', 'hold', 'pin'], 'entrance.animation': ['unfold', 'fade', 'none'],
};
const LIMITS: Record<string, [number, number]> = {
  'appearance.textScale': [0.9, 1.25], 'calendar.dayStart': [0, 12], 'calendar.appointmentLength': [5, 480], 'focus.work': [1, 180], 'focus.short': [1, 60], 'focus.long': [1, 90], 'focus.rounds': [1, 12], 'notifications.lead': [0, 120],
};
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const isHex = (v: unknown) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
/** The value to store for one setting, or undefined if this isn't something it can be. */
const accept = (path: string, v: unknown, like: unknown): unknown => {
  if (CHOICES[path] ? !CHOICES[path].includes(v) : typeof v !== typeof like || like === null || Array.isArray(like)) return undefined;
  if (path === 'appearance.accent') return isHex(v) ? v : undefined;
  const limit = LIMITS[path];
  return limit ? (Number.isFinite(v) ? Math.min(limit[1], Math.max(limit[0], v as number)) : undefined) : v;
};

/* ── Defaults ──────────────────────────────────────────────────────────────
   Three layers, later ones winning: what StudyHub ships with, what this site was published with
   (src/config/site-defaults.json) and what was set for this browser in the Creator console.
   They only fill in what someone hasn't chosen yet. A saved preference is never changed by them. */

export const DEFAULTABLE = [
  'appearance.family', 'appearance.theme', 'appearance.accentMode', 'appearance.accent', 'appearance.contrast', 'appearance.density', 'appearance.font', 'appearance.textScale', 'appearance.motion', 'appearance.backdrop',
  'workspace.dock', 'workspace.dockSize', 'workspace.dockLabels', 'workspace.landing', 'workspace.showClock',
  'calendar.view', 'calendar.weekStart', 'calendar.timeFormat', 'calendar.colorBy', 'calendar.weekNumbers', 'calendar.appointmentLength',
  'todo.sort', 'todo.group', 'todo.weighting',
] as const;
export type DefaultPath = (typeof DEFAULTABLE)[number];
export type Defaults = Partial<Record<DefaultPath, string | number | boolean>>;
const at = (p: Preferences, path: string) => { const [section, key] = path.split('.'); return (p[section as keyof Preferences] as Record<string, unknown>)[key]; };
export const parseDefaults = (input: unknown): Defaults =>
  Object.fromEntries(DEFAULTABLE.flatMap((path) => { const v = accept(path, isObj(input) ? input[path] : undefined, at(DEFAULTS, path)); return v === undefined ? [] : [[path, v]]; }));

const LOCAL = storageKey('defaults');
const loadLocal = (): Defaults => { try { return parseDefaults(JSON.parse(localStorage.getItem(LOCAL) ?? '{}')); } catch { return {}; } };
export const SITE_DEFAULTS = parseDefaults(site);
/** Defaults set for this browser. */
export const useLocalDefaults = create<{ values: Defaults }>()(() => ({ values: loadLocal() }));
/** Sets one default for this browser, or with undefined goes back to the one below it. */
export const setDefault = (path: DefaultPath, value: string | number | boolean | undefined) => {
  const values = parseDefaults({ ...useLocalDefaults.getState().values, [path]: value });
  useLocalDefaults.setState({ values });
  try { localStorage.setItem(LOCAL, JSON.stringify(values)); } catch { /* Applies until the tab closes. */ }
};
export const clearDefaults = () => { useLocalDefaults.setState({ values: {} }); try { localStorage.removeItem(LOCAL); } catch { /* Nothing was stored. */ } };
export const defaults = (local: Defaults = useLocalDefaults.getState().values): Preferences => {
  const out = structuredClone(DEFAULTS) as unknown as Record<string, Record<string, unknown>>;
  for (const [path, v] of Object.entries({ ...SITE_DEFAULTS, ...local })) { const [section, key] = path.split('.'); out[section][key] = v; }
  return out as unknown as Preferences;
};

/** Merges stored or imported values over the defaults, ignoring anything missing, unknown or invalid. */
export function parsePreferences(input: unknown): Preferences {
  const src = isObj(input) ? input : {};
  const out = defaults() as unknown as Record<string, Record<string, unknown>>;
  for (const [section, values] of Object.entries(out)) {
    const given = isObj(src[section]) ? (src[section] as Record<string, unknown>) : {};
    for (const key of Object.keys(values)) {
      const v = accept(`${section}.${key}`, given[key], (DEFAULTS as unknown as typeof out)[section][key]);
      if (v !== undefined) values[key] = v;
    }
  }
  const p = out as unknown as Preferences;
  // Before 2.1 there was only a chosen accent. One that isn't the original blue was picked on purpose.
  const look = isObj(src.appearance) ? src.appearance : {};
  if (look.accentMode === undefined && isHex(look.accent)) p.appearance.accentMode = String(look.accent).toLowerCase() === DEFAULTS.appearance.accent.toLowerCase() ? 'theme' : 'custom';
  // Saved before 2.1 means the theme was Paper or Board, whatever the default has become since.
  if (look.family === undefined && look.theme !== undefined) p.appearance.family = 'paper';
  p.profile.name = p.profile.name.slice(0, 60);

  const ws = isObj(src.workspace) ? src.workspace : {};
  const known = (v: unknown): AppId[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is AppId => APP_IDS.includes(x as AppId)))] : []);
  const order = known(ws.appOrder);
  // Apps added in a later version join the end instead of disappearing.
  p.workspace.appOrder = [...order, ...APP_IDS.filter((a) => !order.includes(a))];
  if (Array.isArray(ws.pinned)) p.workspace.pinned = known(ws.pinned);

  const home = isObj(src.home) && Array.isArray(src.home.widgets) ? src.home.widgets : [];
  const widgets = home.filter((w): w is { id: WidgetId; on: boolean } => isObj(w) && WIDGET_IDS.includes(w.id as WidgetId)).map((w) => ({ id: w.id, on: w.on === true }));
  const seen = new Set(widgets.map((w) => w.id));
  p.home.widgets = [...widgets.filter((w, i) => widgets.findIndex((x) => x.id === w.id) === i), ...DEFAULTS.home.widgets.filter((w) => !seen.has(w.id))];

  const pin = isObj(src.entrance) ? src.entrance.pin : null;
  p.entrance.pin = isObj(pin) && typeof pin.salt === 'string' && typeof pin.hash === 'string' ? { salt: pin.salt, hash: pin.hash } : null;
  if (p.entrance.mode === 'pin' && !p.entrance.pin) p.entrance.mode = 'button';
  return p;
}

const KEY = storageKey('prefs');
const load = (): Preferences => {
  try { return parsePreferences(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { return parsePreferences(null); }
};

export const usePrefs = create<Preferences>()(() => load());
usePrefs.subscribe((p) => {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* Preferences still apply for this visit. */ }
});
if (typeof window !== 'undefined') {
  // Written down on the first visit, so that defaults changed later are for new starts and never restyle this one.
  try { if (localStorage.getItem(KEY) === null) localStorage.setItem(KEY, JSON.stringify(usePrefs.getState())); } catch { /* As above. */ }
  window.addEventListener('storage', (e) => {
    if (e.key === KEY && e.newValue !== JSON.stringify(usePrefs.getState())) usePrefs.setState(load(), true);
  });
}

export const prefs = () => usePrefs.getState();
export const setPref = <S extends keyof Preferences>(section: S, patch: Partial<Preferences[S]>) =>
  usePrefs.setState((p) => ({ [section]: { ...p[section], ...patch } }) as Partial<Preferences>);
export const resetPrefs = () => usePrefs.setState(parsePreferences({ profile: prefs().profile }), true);
export const replacePrefs = (p: Preferences) => usePrefs.setState(p, true);
