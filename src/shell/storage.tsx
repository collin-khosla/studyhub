import { Download, RotateCw, TriangleAlert } from 'lucide-react';
import { Component, useEffect, useState, type ErrorInfo, type ReactNode } from 'react';
import { moveToStorage, openStorage, runTemporarily, type Recovered } from '@/core/boot';
import { wouldLoseWork } from '@/core/state/unsaved';
import { get, saveAll, useStorage } from '@/core/store';
import type { StorageReason } from '@/core/storage/adapter';
import { exportBackup } from '@/features/backup';
import { Button, confirm, Mark, toast } from '@/ui';
import { openNote } from './shellStore';

/** Tells people what happened to words a crash or a closed tab had cut off. */
export const announceRecovered = (r: Recovered | null) => {
  if (!r) return;
  const named = (id: string) => `“${get('notes', id)?.title || 'Untitled note'}”`;
  const open = (id: string) => ({ action: { label: 'Open', run: () => openNote(id) } });
  for (const id of r.restored) toast(`Recovered unsaved writing in ${named(id)}`, open(id));
  for (const id of r.archived) toast(`Unsaved writing for ${named(id)} is in its version history`, get('notes', id) && open(id));
};

/** Asks before closing the tab, but only when something would really be lost. */
export function useLeaveGuard() {
  useEffect(() => {
    const ask = (e: BeforeUnloadEvent) => { if (wouldLoseWork()) e.preventDefault(); };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, []);
}

/** Stays on screen for as long as nothing is being saved. */
export function StorageBanner() {
  const temporary = useStorage((s) => s.status === 'ready' && s.kind === 'memory');
  const reason = useStorage((s) => s.problem?.reason);
  const [busy, setBusy] = useState(false);
  if (!temporary) return null;
  const retry = async () => {
    setBusy(true);
    try { await saveAll(); await moveToStorage(); toast('Storage works again. Everything you added is now saved in this browser.'); }
    catch { toast('The browser still isn’t allowing it. Turn off private browsing or allow site data for this page, then try again.', { tone: 'error' }); }
    setBusy(false);
  };
  return (
    <div className="store-banner" role="alert">
      <TriangleAlert size={18} aria-hidden />
      <p><strong>Nothing is being saved.</strong> {reason === 'blocked' ? 'This browser isn’t letting StudyHub store anything, so what you add is gone when this tab closes.' : 'You’re working without your saved work. What you add here is gone when this tab closes.'}</p>
      <Button size="sm" icon={Download} onClick={() => void exportBackup('recovery')}>Download a copy</Button>
      <Button size="sm" icon={RotateCw} disabled={busy} onClick={() => void retry()}>{busy ? 'Trying…' : 'Try again'}</Button>
    </div>
  );
}

const FAILURE: Record<Exclude<StorageReason, 'blocked' | 'quota'>, { title: string; body: string }> = {
  busy: { title: 'Another StudyHub tab is in the way', body: 'Your work is safe, but another tab is using it. Close other StudyHub tabs and windows, then try again.' },
  newer: { title: 'This page is out of date', body: 'Your work was saved by a newer version of StudyHub. Reload to get that version. Nothing has been changed.' },
  unreadable: { title: 'Your work couldn’t be opened', body: 'StudyHub hasn’t changed or deleted anything, but the browser wouldn’t open it. Closing other tabs, restarting the browser or freeing up disk space usually helps.' },
  unknown: { title: 'Your work couldn’t be opened', body: 'StudyHub hasn’t changed or deleted anything, but something went wrong while opening it. Try again, or restart the browser.' },
};
/** Shown instead of an empty app, which would look as if everything had been deleted. */
export function StorageFailure() {
  const problem = useStorage((s) => s.problem);
  const reason = problem?.reason ?? 'unknown';
  const { title, body } = FAILURE[reason as keyof typeof FAILURE] ?? FAILURE.unknown;
  const without = async () => {
    if (await confirm({ title: 'Open without your saved work?', action: 'Open anyway', body: 'You’ll start with an empty StudyHub, and nothing you add will be kept after you close the tab. The work you saved before isn’t touched.' })) await runTemporarily();
  };
  return (
    <main className="store-fail">
      <Mark size={46} />
      <h1>{title}</h1>
      <p>{body}</p>
      <div>
        {reason === 'newer' ? <Button variant="primary" onClick={() => location.reload()}>Reload</Button> : <Button variant="primary" icon={RotateCw} onClick={() => void openStorage().then(announceRecovered)}>Try again</Button>}
        {reason !== 'newer' && <Button variant="ghost" onClick={() => void without()}>Open without it</Button>}
      </div>
    </main>
  );
}

/** The last line of defence: if the shell itself breaks, there is still a way to get your work out. */
export class RootBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('StudyHub crashed', error, info.componentStack); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="store-fail" role="alert"><h1>StudyHub ran into a problem</h1><p>What you saved is still stored in this browser. Reloading usually fixes this.</p>
        <div><Button variant="primary" onClick={() => location.reload()}>Reload</Button><Button variant="ghost" icon={Download} onClick={() => void exportBackup('recovery')}>Download a copy</Button></div></main>
    );
  }
}
