import { Tooltip } from 'radix-ui';
import { useEffect, useMemo, useRef } from 'react';
import { FlaskConical } from 'lucide-react';
import { SANDBOX, storageKey } from '@/core/env';
import { prefs, usePrefs } from '@/core/preferences';
import { chime, followOtherTabs, PHASE_LABEL, syncLengths, tickTimer, useTimer } from '@/core/state/focusTimer';
import { useStorage } from '@/core/store';
import { schemeOf } from '@/core/themes';
import { ItemEditorHost } from '@/features/ItemEditor';
import { newAppointment, newAssignment, newEvent } from '@/features/itemActions';
import { PickerHost } from '@/features/picker';
import { RescheduleHost } from '@/features/Reschedule';
import { UploadStatus } from '@/features/files';
import { ThemeTrialBar, useThemeTrial } from '@/features/ThemeGallery';
import { ResourcePreviewHost } from '@/features/ResourcePreview';
import { Home } from '@/home/Home';
import { APPS } from '@/shell/apps';
import { StorageBanner, StorageFailure, useLeaveGuard } from '@/shell/storage';
import { useNotices } from '@/shell/notices';
import { OverlayHosts } from '@/shell/Overlays';
import { SearchPaletteHost } from '@/shell/SearchPalette';
import { goHome, openApp, setOverlay, useShell } from '@/shell/shellStore';
import { UpdatePrompt } from '@/shell/pwa';
import { drawTitle } from '@/shell/title';
import { Workspace } from '@/shell/Workspace';
import { ConfirmHost, Spinner, toast, ToastHost } from '@/ui';

/** The tag makes a second open tab replace the first one's notification instead of repeating it. */
const systemNotify = (title: string, body: string, tag: string, open?: () => void): boolean => {
  if (!prefs().notifications.system || typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
  const options = { body, tag, icon: `${import.meta.env.BASE_URL}icon-192.png` };
  try {
    const n = new Notification(title, options);
    n.onclick = () => { window.focus(); n.close(); open?.(); };
  } catch {
    // Phones only allow notifications sent through the service worker.
    void navigator.serviceWorker?.getRegistration().then((r) => r?.showNotification(title, options)).catch(() => {});
  }
  return true;
};

/** Mirrors appearance preferences onto <html>, where the design tokens read them. */
function useAppearance() {
  const chosen = usePrefs((p) => p.appearance);
  const trial = useThemeTrial((s) => s.look);
  const a = useMemo(() => ({ ...chosen, ...trial }), [chosen, trial]);
  useEffect(() => {
    const root = document.documentElement;
    const strong = matchMedia('(prefers-contrast: more)');
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => {
      root.dataset.theme = schemeOf(a.family, a.theme, dark.matches);
      if (a.contrast === 'high' || (a.contrast === 'system' && strong.matches)) root.dataset.contrast = 'high'; else delete root.dataset.contrast;
      root.style.setProperty('--boot', 'var(--desk)');
      root.dataset.motion = a.motion === 'system' ? (calm.matches ? 'reduced' : 'full') : a.motion;
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', getComputedStyle(root).getPropertyValue('--desk').trim());
    };
    root.dataset.family = a.family;
    root.dataset.density = a.density;
    root.dataset.font = a.font;
    root.dataset.noteFont = a.noteFont;
    root.dataset.backdrop = a.backdrop;
    if (a.accentMode === 'custom') root.style.setProperty('--accent-raw', a.accent); else root.style.removeProperty('--accent-raw');
    root.style.setProperty('--text-scale', String(a.textScale));
    apply();
    for (const q of [dark, calm, strong]) q.addEventListener('change', apply);
    return () => { for (const q of [dark, calm, strong]) q.removeEventListener('change', apply); };
  }, [a]);
}

function useShortcuts() {
  useEffect(() => {
    let goUntil = 0;
    const onKey = (e: KeyboardEvent) => {
      const s = useShell.getState();
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        if (!s.unlocked) return;
        e.preventDefault();
        return setOverlay(s.overlay === 'search' ? null : 'search');
      }
      const t = e.target as HTMLElement;
      if (!prefs().workspace.singleKeys || s.askPin || !s.unlocked || e.metaKey || e.ctrlKey || e.altKey || t.closest('input, textarea, select, [contenteditable], [role=dialog], [role=menu], [role=listbox]')) return;
      const k = e.key.toLowerCase();
      if (Date.now() < goUntil) {
        goUntil = 0;
        delete document.body.dataset.goto;
        const app = Object.values(APPS).find((a) => a.key === k);
        if (app) { e.preventDefault(); openApp(app.id); }
        else if (k === 'h') { e.preventDefault(); goHome(); }
        return;
      }
      if (k === 'g') {
        goUntil = Date.now() + 1200;
        document.body.dataset.goto = '1';
        setTimeout(() => { delete document.body.dataset.goto; }, 1200);
      } else if (k === 'q') { e.preventDefault(); setOverlay('capture'); }
      else if (k === 'n') { e.preventDefault(); newAssignment(); }
      else if (k === 'p') { e.preventDefault(); newAppointment(); }
      else if (k === 'e') { e.preventDefault(); newEvent(); }
      else if (k === '?') setOverlay('shortcuts');
    };
    // Capture phase, so "G then C" wins over an app's own single-key shortcuts.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
}

function useTimerEngine() {
  const focus = usePrefs((p) => p.focus);
  useEffect(syncLengths, [focus]);
  useEffect(followOtherTabs, []);
  useEffect(() => useTimer.subscribe(drawTitle), []);
  useEffect(() => {
    const t = setInterval(() => {
      const done = tickTimer();
      drawTitle();
      if (!done) return;
      if (prefs().focus.chime) chime();
      const text = done === 'work' ? 'Focus session complete. Time for a break.' : `${PHASE_LABEL[done]} is over. Ready when you are.`;
      toast(text, { action: { label: 'Open Focus', run: () => openApp('focus') } });
      systemNotify('StudyHub', text, 'focus', () => openApp('focus'));
    }, 500);
    return () => clearInterval(t);
  }, []);
}

/** What has been sent, so a reload or a second tab doesn't send it again. */
const SENT = storageKey('reminded');
const sent = (): string[] => { try { const v: unknown = JSON.parse(localStorage.getItem(SENT) ?? '[]'); return Array.isArray(v) ? (v as string[]) : []; } catch { return []; } };
function EventReminders() {
  const notices = useNotices();
  const on = usePrefs((p) => p.notifications.system);
  const here = useRef(new Set<string>());
  useEffect(() => {
    for (const n of notices) {
      if (!on || !n.remind || here.current.has(n.remind) || sent().includes(n.remind)) continue;
      if (!systemNotify(n.title, n.detail, n.remind, n.open)) continue;
      here.current.add(n.remind);
      try { localStorage.setItem(SENT, JSON.stringify([...sent(), n.remind].slice(-300))); } catch { /* Remembered until the tab closes. */ }
    }
  }, [notices, on]);
  return null;
}

export function App() {
  const stage = useShell((s) => s.stage);
  const entering = useShell((s) => s.entering);
  const status = useStorage((s) => s.status);
  useAppearance();
  useShortcuts();
  useTimerEngine();
  useLeaveGuard();
  if (status === 'loading') return <Spinner />;
  if (status === 'failed') return <><StorageFailure /><ConfirmHost /><ToastHost /></>;
  return (
    <Tooltip.Provider delayDuration={450} skipDelayDuration={200}>
      <div className="frame">
        {SANDBOX && <div className="sandbox-bar" role="region" aria-label="Test environment"><FlaskConical size={15} aria-hidden /><p><strong>Test environment.</strong> It has its own data. Nothing here touches your real work.</p><a href={location.pathname}>Leave</a></div>}
        <StorageBanner />
        <div className="frame-body">
          {stage === 'workspace' && <Workspace />}
          {(stage === 'home' || entering) && <Home leaving={entering} />}
        </div>
      </div>
      <SearchPaletteHost />
      <OverlayHosts />
      <ItemEditorHost />
      <RescheduleHost />
      <ResourcePreviewHost />
      <PickerHost />
      <ConfirmHost />
      <EventReminders />
      <UpdatePrompt />
      <UploadStatus />
      <ThemeTrialBar />
      <ToastHost />
    </Tooltip.Provider>
  );
}
