import { SANDBOX } from '../env';
import { usePrefs } from '../preferences';
import { DATA_VERSION, TYPE } from '../schema';
import { useErrors } from '../state/errors';
import { useFlags } from '../state/flags';
import { useData, useStorage } from '../store';
import { TABLES, type BaseRecord } from '../types';
import { storageEstimate } from './files';
import type { IntegrityReport } from './integrity';
import type { IndexHealth } from './search';

/** Live counts, from the records themselves. */
export function countData(s = useData.getState()) {
  const live = <T extends { deletedAt: number | null }>(m: Readonly<Record<string, T>>) => Object.values(m).filter((r) => r.deletedAt === null);
  const items = live(s.items);
  const appointments = items.filter((i) => i.typeId === TYPE.appointment).length;
  const tasks = items.filter((i) => s.itemTypes[i.typeId]?.tracksCompletion ?? true).length;
  const resources = live(s.resources);
  return {
    tasks, appointments, events: items.length - tasks - appointments, repeating: items.filter((i) => i.repeat).length,
    notes: live(s.notes).length, files: resources.filter((r) => r.kind === 'file').length, links: resources.filter((r) => r.kind === 'link').length, folders: live(s.folders).length,
    subjects: live(s.subjects).length, types: live(s.itemTypes).length, focusSessions: live(s.sessions).length, noteVersions: live(s.revisions).length,
    examples: TABLES.reduce((n, t) => n + (Object.values(s[t]) as (BaseRecord & { sample?: boolean })[]).filter((r) => r.sample && r.deletedAt === null).length, 0),
    deleted: TABLES.reduce((n, t) => n + (t === 'revisions' ? 0 : (Object.values(s[t]) as BaseRecord[]).filter((r) => r.deletedAt !== null).length), 0),
    fileBytes: Object.values(s.resources).reduce((n, r) => n + r.size, 0),
  };
}

/** The browser's name and version, without the rest of the user agent. */
export const browserName = (ua = navigator.userAgent): string => {
  const pick = ([['Edg', 'Edge'], ['OPR', 'Opera'], ['Firefox', 'Firefox'], ['FxiOS', 'Firefox'], ['CriOS', 'Chrome'], ['Chrome', 'Chrome'], ['HeadlessChrome', 'Chrome'], ['Version', 'Safari']] as const)
    .map(([k, name]) => { const v = ua.match(new RegExp(`\\b${k}/(\\d+(?:\\.\\d+)?)`))?.[1]; return v && `${name} ${v}`; }).find(Boolean);
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : 'an unknown system';
  return `${pick ?? 'An unknown browser'} on ${os}`;
};

export interface OfflineState { supported: boolean; registered: boolean; controls: boolean; waiting: boolean; state: string | null; caches: { name: string; entries: number }[] }
export async function offlineState(): Promise<OfflineState> {
  const none: OfflineState = { supported: 'serviceWorker' in navigator, registered: false, controls: false, waiting: false, state: null, caches: [] };
  if (!none.supported) return none;
  try {
    const r = await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL);
    const names = 'caches' in globalThis ? (await caches.keys()).filter(isOurs) : [];
    return { ...none, registered: !!r, controls: !!navigator.serviceWorker.controller, waiting: !!r?.waiting, state: r?.active?.state ?? r?.installing?.state ?? null, caches: await Promise.all(names.map(async (name) => ({ name: name.startsWith('fonts') ? 'Extra fonts' : 'The app itself', entries: (await (await caches.open(name)).keys()).length }))) };
  } catch { return none; }
}
/** Other sites can share an address during development, so only StudyHub's own caches count. */
const isOurs = (name: string) => name === 'fonts' || (name.startsWith('workbox-precache') && name.endsWith(new URL(import.meta.env.BASE_URL, location.href).href));
/** Throws away the offline copy of the app so the next load fetches a fresh one. Nothing anyone made is in there. */
export async function dropOfflineCopy() {
  for (const n of (await caches.keys()).filter(isOurs)) await caches.delete(n);
  await (await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL))?.unregister();
}

/**
 * The report people can send along when they ask for help. It is put together from this list and
 * nothing else, so a new field on a record can't slip into it. No titles, names, text, places or addresses.
 */
export async function buildReport(found: { integrity: IntegrityReport | null; index: IndexHealth | null }) {
  const storage = useStorage.getState(), p = usePrefs.getState(), space = await storageEstimate();
  const { appearance: a, workspace: w, calendar: c } = p;
  return {
    report: 'StudyHub diagnostics', madeAt: new Date().toISOString(),
    leftOut: 'Titles, notes, descriptions, places, file names, file contents, links, subject names, your name, PINs, passwords and sessions.',
    app: { version: __APP_VERSION__, commit: __BUILD__.commit, builtFromUncommittedFiles: __BUILD__.changed, mode: import.meta.env.MODE, dataVersion: DATA_VERSION, testEnvironment: SANDBOX },
    browser: { name: browserName(), language: navigator.language, online: navigator.onLine, window: `${innerWidth}×${innerHeight}`, pixelRatio: devicePixelRatio, touch: matchMedia('(pointer: coarse)').matches, installed: matchMedia('(display-mode: standalone)').matches, timeZoneOffset: new Date().getTimezoneOffset(), notifications: typeof Notification === 'undefined' ? 'unsupported' : Notification.permission },
    storage: { kind: storage.kind, status: storage.status, pendingWrites: storage.pending, unreadableRecords: storage.damaged, problem: storage.problem?.reason ?? null, usedBytes: space?.usage ?? null, quotaBytes: space?.quota ?? null, protected: (await navigator.storage?.persisted?.().catch(() => null)) ?? null },
    counts: countData(),
    settings: { theme: a.family, mode: a.theme, accent: a.accentMode, contrast: a.contrast, density: a.density, font: a.font, textScale: a.textScale, motion: a.motion, dock: w.dock, singleKeys: w.singleKeys, calendarView: c.view, weekStart: c.weekStart, timeFormat: c.timeFormat, entrance: p.entrance.mode, systemNotifications: p.notifications.system },
    experiments: useFlags.getState(),
    offline: await offlineState(),
    integrity: found.integrity && { at: new Date(found.integrity.at).toISOString(), records: found.integrity.records, files: found.integrity.files, findings: found.integrity.findings.map(({ id, state, count }) => ({ id, state, count })) },
    search: found.index,
    recentErrors: useErrors.getState().list.map(({ at, from, name, message }) => ({ at: new Date(at).toISOString(), from, name, message })),
  };
}
