import { registerSW } from 'virtual:pwa-register';
import { create } from 'zustand';
import { saveAll } from '@/core/store';
import { Button } from '@/ui';

interface InstallEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
interface PwaState { offlineReady: boolean; updateReady: boolean; installEvent: InstallEvent | null; installed: boolean }
const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const usePwaState = create<PwaState>()(() => ({ offlineReady: false, updateReady: false, installEvent: null, installed: standalone() }));

window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); usePwaState.setState({ installEvent: e as InstallEvent }); });
window.addEventListener('appinstalled', () => usePwaState.setState({ installEvent: null, installed: true }));

const applyUpdate = registerSW({
  onNeedRefresh: () => usePwaState.setState({ updateReady: true }),
  onOfflineReady: () => usePwaState.setState({ offlineReady: true }),
  // Already controlled by a service worker means the shell was cached on an earlier visit.
  onRegisteredSW: (_url, registration) => {
    if (navigator.serviceWorker.controller) usePwaState.setState({ offlineReady: true });
    if (!registration) return;
    // An installed app can stay open for days, and browsers only look for new versions when a page loads.
    let last = Date.now();
    const look = () => { if (document.visibilityState === 'visible' && navigator.onLine && Date.now() - last > 3_600_000) { last = Date.now(); registration.update().catch(() => {}); } };
    setInterval(look, 600_000);
    document.addEventListener('visibilitychange', look);
  },
});

export function usePwa() {
  const s = usePwaState();
  const install = async () => {
    if (!s.installEvent) return;
    await s.installEvent.prompt();
    const { outcome } = await s.installEvent.userChoice;
    usePwaState.setState({ installEvent: null, ...(outcome === 'accepted' && { installed: true }) });
  };
  return { offlineReady: s.offlineReady, installed: s.installed, canInstall: !!s.installEvent && !s.installed, install };
}

/** Updates wait for permission, so a new version never reloads the page mid-sentence. */
export function UpdatePrompt() {
  const ready = usePwaState((s) => s.updateReady);
  if (!ready) return null;
  return (
    <div className="update-bar" role="status"><span><strong>A new version is ready.</strong> Updating saves your work and reloads StudyHub.</span>
      <Button size="sm" variant="ghost" onClick={() => usePwaState.setState({ updateReady: false })}>Later</Button>
      <Button size="sm" variant="primary" onClick={() => void saveAll().then(() => applyUpdate(true))}>Update</Button></div>
  );
}
