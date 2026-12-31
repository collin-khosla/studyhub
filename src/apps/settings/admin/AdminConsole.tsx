import { Activity, Database, Gauge, HeartPulse, KeyRound, Lock, Palette, SlidersHorizontal, WifiOff, Wrench, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState, type ComponentType, type FormEvent, type ReactNode } from 'react';
import { fmtTime, nowTime } from '@/core/dates';
import { SANDBOX } from '@/core/env';
import { usePrefs } from '@/core/preferences';
import { checkAdmin, confirmAdmin, expireAdmin, signIn, signOut, useAdmin } from '@/core/state/admin';
import { setSession, useSession } from '@/core/state/session';
import { openSettings } from '@/shell/shellStore';
import { Button, cx, Field, Input, Spinner, toast } from '@/ui';
import { ActivityPanel, DefaultsPanel, ToolsPanel } from './toolPanels';
import { DataPanel, DiagnosticsPanel, OverviewPanel, ThemesPanel } from './panels';
import './admin.css';

const PANELS: { id: string; name: string; icon: LucideIcon; about: string; view: ComponentType }[] = [
  { id: 'overview', name: 'Overview', icon: Gauge, about: 'How this StudyHub is doing right now.', view: OverviewPanel },
  { id: 'data', name: 'Data', icon: Database, about: 'Backups, checks, recovery and, at the very end, starting over.', view: DataPanel },
  { id: 'themes', name: 'Appearance and themes', icon: Palette, about: 'Every theme, what it is made of, and whether it can be read.', view: ThemesPanel },
  { id: 'diagnostics', name: 'Diagnostics', icon: HeartPulse, about: 'What works, what doesn’t, and a report to send when asking for help.', view: DiagnosticsPanel },
  { id: 'tools', name: 'Creator tools', icon: Wrench, about: 'Experiments, a separate test environment and troubleshooting.', view: ToolsPanel },
  { id: 'defaults', name: 'Defaults and categories', icon: SlidersHorizontal, about: 'What StudyHub starts with, and how each kind of item looks.', view: DefaultsPanel },
  { id: 'activity', name: 'Activity', icon: Activity, about: 'What this console was used for on this device.', view: ActivityPanel },
];

const Note = ({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) => (
  <div className="gate"><Icon size={26} strokeWidth={1.7} aria-hidden /><h3>{title}</h3>{children}
    <p className="muted small">Backups, themes and everything else you need day to day don’t require signing in. They’re in <button type="button" className="link-btn" onClick={() => openSettings('data')}>Data and backup</button> and <button type="button" className="link-btn" onClick={() => openSettings('appearance')}>Appearance</button>.</p>
  </div>
);
const PROBLEM: Record<string, string> = {
  missing: 'One or both of the values below aren’t set.', placeholder: 'One of the values below is still the example from .env.example.', secret: 'The session secret is shorter than 32 characters, or the same as the password.',
};

function SignIn() {
  const expired = useAdmin((s) => s.expired);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError(null);
    const problem = await signIn(password);
    setPassword('');
    setBusy(false);
    setError(problem);
  };
  return (
    <Note icon={KeyRound} title="Administrator sign-in">
      <p>{expired ? 'The console locked itself after 15 minutes without use. Sign in to carry on.' : 'Tools for looking after StudyHub. The server checks the password, and it isn’t kept in this browser.'}</p>
      <form onSubmit={(e) => void submit(e)}>
        <Field label="Administrator password" error={error}>{(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!error} type="password" autoComplete="current-password" autoFocus maxLength={500} value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
        <Button variant="primary" type="submit" disabled={!password || busy}>{busy ? 'Checking…' : 'Unlock'}</Button>
      </form>
    </Note>
  );
}

function Gate() {
  const { phase, problem } = useAdmin();
  if (phase === 'locked') return <SignIn />;
  if (phase === 'offline') return <Note icon={WifiOff} title="You’re offline"><p>The password is checked by the server, so signing in needs a connection. The rest of StudyHub works as usual.</p><Button onClick={() => void checkAdmin()}>Try again</Button></Note>;
  if (phase === 'unconfigured') return (
    <Note icon={KeyRound} title="Sign-in isn’t set up yet"><p>{PROBLEM[problem ?? ''] ?? PROBLEM.missing} Until both are right, nobody can open the console.</p>
      <ul className="contains"><li><code>STUDYHUB_ADMIN_PASSWORD</code>: the password you’ll type here</li><li><code>STUDYHUB_ADMIN_SESSION_SECRET</code>: at least 32 random characters</li></ul>
      <p>On Vercel, add them under Settings, Environment Variables, then redeploy. On your computer, copy <code>.env.example</code> to <code>.env.local</code>, fill it in and restart StudyHub.</p><Button onClick={() => void checkAdmin()}>Check again</Button></Note>
  );
  if (phase === 'unavailable') return <Note icon={KeyRound} title="The sign-in service didn’t answer"><p>The console needs the small server function that comes with StudyHub. It isn’t there when StudyHub is hosted as plain files, and it can be out of reach for a moment.</p><Button onClick={() => void checkAdmin()}>Try again</Button></Note>;
  return <Spinner />;
}

/** Keeps the session alive while the console is in use, and locks it when it isn't. */
function useSessionWatch() {
  const renewed = useRef(0);
  useEffect(() => {
    renewed.current = Date.now();
    const t = setInterval(expireAdmin, 5000);
    const wake = () => { if (document.visibilityState === 'visible') expireAdmin(); };
    document.addEventListener('visibilitychange', wake);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', wake); };
  }, []);
  return () => { if (Date.now() - renewed.current > 60_000) { renewed.current = Date.now(); void confirmAdmin(); } };
}

function Console() {
  const { admin } = useSession((s) => s.settings);
  const { idleUntil, endsAt } = useAdmin();
  const mode = usePrefs((p) => p.calendar.timeFormat);
  const used = useSessionWatch();
  const panel = PANELS.find((p) => p.id === admin) ?? PANELS[0];
  const leave = async () => { if (!(await signOut())) toast('Locked here. The server couldn’t be reached, so the sign-in ends by itself within 15 minutes.', { tone: 'error' }); };
  return (
    <div className="console" onPointerDown={used} onKeyDown={used}>
      <div className="console-bar">
        <span className="chip good">{SANDBOX ? 'Test environment only' : 'This browser only'}</span>
        <span className="muted small num">Locks at {fmtTime(nowTime(new Date(Math.min(idleUntil, endsAt))), mode)} if you stop using it</span>
        <Button size="sm" icon={Lock} onClick={() => void leave()}>Log out</Button>
      </div>
      <p className="set-about">Everything here works on the StudyHub in this browser. It can’t see or change what other people who visit this site have saved, because their work never leaves their own devices.</p>
      <nav className="console-nav" aria-label="Console">{PANELS.map((p) => <button key={p.id} type="button" aria-current={p === panel ? 'page' : undefined} onClick={() => setSession('settings', { admin: p.id })}><p.icon size={16} aria-hidden />{p.name}</button>)}</nav>
      <section key={panel.id} className="console-panel" aria-label={panel.name}><h3 className="console-title">{panel.name}</h3><p className="set-about">{panel.about}</p><panel.view /></section>
    </div>
  );
}

export default function AdminConsole() {
  const open = useAdmin((s) => s.phase === 'unlocked');
  useEffect(() => { void checkAdmin(); }, []);
  return <div className={cx('admin', open && 'open')}>{open ? <Console /> : <Gate />}</div>;
}
