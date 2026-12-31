import { ArrowRight, CalendarClock, CalendarPlus, FileUp, ListPlus, Lock, NotebookPen, Settings2 } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { fmt } from '@/core/dates';
import { prefs, setPref, usePrefs } from '@/core/preferences';
import { hasSample, loadSample } from '@/core/services/sample';
import { checkPin } from '@/core/services/pin';
import { setSession, useSession } from '@/core/state/session';
import { useData } from '@/core/store';
import { removeExamples } from '@/features/examples';
import { uploadAnywhere } from '@/features/create';
import { newAppointment, newAssignment, newNote, newTask } from '@/features/itemActions';
import { APPS } from '@/shell/apps';
import { setTitle } from '@/shell/title';
import { enter, goHome, openSettings, unlock, useShell } from '@/shell/shellStore';
import { AppIcon, Button, confirm, cx, Dialog, Field, Input, toast, Wordmark } from '@/ui';
import { eventWhen, rows, useHomeData, Widget } from './widgets';
import './home.css';

const LINES = [
  'Start with the smallest step. The rest gets easier.', 'You don’t have to finish today. You have to begin.', 'Twenty-five honest minutes beats a whole distracted evening.',
  'Done and learning beats perfect and late.', 'The hard part is opening the book.', 'Steady wins semesters.', 'Ask the question. Someone else has it too.', 'Rest counts as part of the work.',
  'One page, then another.', 'Confusion is what learning feels like from the inside.', 'Make it easy for tomorrow’s you.', 'You’ve gotten through hard weeks before.', 'Small, daily and unglamorous works.', 'Progress is allowed to be quiet.',
];
const greeting = (h: number) => (h < 5 ? 'Still up' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening');

/** Hold to enter. A quick press reveals a plain button, so nobody is locked out by a gesture. */
function HoldButton({ label, onDone }: { label: string; onDone: () => void }) {
  const [holding, setHolding] = useState(false);
  const [missed, setMissed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const begin = () => { if (holding) return; setHolding(true); timer.current = setTimeout(onDone, 900); };
  const end = () => { if (holding) { clearTimeout(timer.current); setHolding(false); setMissed(true); } };
  useEffect(() => () => clearTimeout(timer.current), []);
  const key = (fn: () => void) => (e: KeyboardEvent) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); fn(); } };
  return (
    <div className="hold-wrap">
      <button type="button" className={cx('btn btn-primary btn-lg enter hold', holding && 'holding')} onPointerDown={begin} onPointerUp={end} onPointerLeave={end} onPointerCancel={end} onKeyDown={key(begin)} onKeyUp={key(end)} onBlur={end} onContextMenu={(e) => e.preventDefault()}><span>{label}</span></button>
      {missed && !holding && <button type="button" className="link-btn" onClick={onDone}>Enter without holding</button>}
    </div>
  );
}

function PinDialog() {
  const open = useShell((s) => s.askPin);
  const pin = usePrefs((p) => p.entrance.pin);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const close = () => { useShell.setState({ askPin: false, target: null }); setValue(''); setError(null); };
  const submit = async () => {
    if (!pin) return unlock();
    if (await checkPin(value, pin)) { setValue(''); setError(null); unlock(); } else { setError('That PIN doesn’t match. Try again.'); setValue(''); }
  };
  const forgot = async () => {
    close();
    const ok = await confirm({ title: 'Remove the PIN?', action: 'Remove PIN', danger: true, typeToConfirm: 'remove', body: 'The PIN is a courtesy lock for shared computers. It doesn’t encrypt anything, so it can be removed here. Your data stays as it is.' });
    if (ok) { setPref('entrance', { pin: null, mode: 'button' }); useShell.setState({ unlocked: true }); toast('PIN removed'); }
  };
  return (
    <Dialog open={open} onClose={close} width={360} title="Enter your PIN" footer={<><Button variant="ghost" className="push" onClick={() => void forgot()}>Forgot PIN</Button><Button variant="primary" disabled={value.length < 4} onClick={() => void submit()}>Unlock</Button></>}>
      <form className="dialog-body" onSubmit={(e) => { e.preventDefault(); void submit(); }}><Field label="PIN" error={error}>{(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!error} autoFocus type="password" inputMode="numeric" autoComplete="off" maxLength={8} className="pin-input" value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, ''))} />}</Field></form>
    </Dialog>
  );
}

const TOUR = [
  ['calendar', 'Assignments, exams and events, with their times and places.'],
  ['todo', 'The same assignments, sorted by what needs you first.'],
  ['archive', 'Files and links, kept by subject and folder.'],
  ['notes', 'Write as you learn. It saves by itself.'],
] as const;
function Welcome({ again }: { again: boolean }) {
  const [name, setName] = useState(() => prefs().profile.name);
  const [busy, setBusy] = useState(false);
  const finish = async (sample: boolean) => {
    setBusy(true);
    // If the examples can't be saved, the choice stays open.
    if (sample && !(await loadSample().then(() => true, () => false))) return setBusy(false);
    setPref('profile', { name: name.trim() });
    setPref('home', { welcomed: true });
    setSession('home', { welcome: false });
    document.querySelector('.home')?.scrollTo(0, 0);
    document.querySelector<HTMLElement>('.enter')?.focus({ preventScroll: true });
  };
  return (
    <form className="welcome" onSubmit={(e) => { e.preventDefault(); void finish(false); }}>
      <h2>Everything for school on one desk</h2>
      <ul className="welcome-apps">{TOUR.map(([id, about]) => <li key={id}><AppIcon id={id} size={34} /><span><strong>{APPS[id].name}</strong>{about}</span></li>)}</ul>
      <Field label="What should we call you?" hint="Only used for your greeting. You can leave it empty.">{(id, d) => <Input id={id} aria-describedby={d} value={name} maxLength={60} autoComplete="given-name" onChange={(e) => setName(e.target.value)} />}</Field>
      <div><Button type="submit" disabled={busy}>{again ? 'Back to my desk' : 'Start fresh'}</Button>{!again && <Button disabled={busy} onClick={() => void finish(true)}>Explore with example data</Button>}</div>
      <p className="muted small">Everything you add stays in this browser, on this device. There are no accounts, and nothing is uploaded, so export a backup now and then. Examples can be removed whenever you like.</p>
    </form>
  );
}

function Hero({ locked }: { locked: boolean }) {
  const d = useHomeData();
  const name = usePrefs((p) => p.profile.name.trim());
  const mode = usePrefs((p) => p.entrance.mode);
  const affirmation = usePrefs((p) => p.home.affirmation);
  const timeFormat = usePrefs((p) => p.calendar.timeFormat);
  const target = useShell((s) => s.target);
  const { today, time } = d.now;
  const count = (n: number, one: string, many: string) => `${n === 1 ? 'One thing is' : `${n} things are`} ${n === 1 ? one : many}`;
  const late = d.overdue.length, due = d.dueToday.length;
  const next = d.events[0];
  const status = [
    late && due ? `${count(late, 'overdue', 'overdue')} and ${due} ${due === 1 ? 'is' : 'are'} due today.` : late ? `${count(late, 'overdue', 'overdue')}.` : due ? `${count(due, 'due today', 'due today')}.` : d.open.length ? 'Nothing is due today.' : 'Your desk is clear.',
    next && next.start === today && next.item.startTime && next.item.startTime > time ? `${next.item.title} is ${eventWhen(next, d.now, timeFormat).replace(/^(Today|In)/, (m) => m.toLowerCase())}.` : '',
  ].filter(Boolean).join(' ');
  const label = target ? `Continue to ${APPS[target].name}` : 'Enter StudyHub';
  return (
    <div className="hero">
      <p className="hero-date">{fmt(today, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
      <h1>{greeting(Number(time.slice(0, 2)))}{name && <>, <span>{name}</span></>}</h1>
      {!locked && <p className="hero-status">{status}</p>}
      {affirmation && <p className="hero-line">{LINES[Number(today.slice(8)) % LINES.length]}</p>}
      <div className="hero-enter">
        {mode === 'hold' ? <HoldButton label={target ? label : 'Hold to enter'} onDone={() => enter()} /> : <Button variant="primary" size="lg" className="enter" onClick={() => enter()}>{locked && <Lock size={17} aria-hidden />}{label}<ArrowRight size={19} aria-hidden /></Button>}
        {mode === 'anywhere' && <span className="muted">or press anywhere</span>}
      </div>
      {!locked && <ul className="hero-quick" aria-label="Quick actions">
        {([['Add assignment', CalendarPlus, newAssignment], ['Add task', ListPlus, newTask], ['Add appointment', CalendarClock, () => newAppointment()], ['Create note', NotebookPen, () => newNote()], ['Upload resource', FileUp, () => void uploadAnywhere()]] as const).map(([l, I, run]) => <li key={l}><Button variant="ghost" icon={I} onClick={run}>{l}</Button></li>)}
      </ul>}
    </div>
  );
}

export function Home({ leaving }: { leaving?: boolean }) {
  const { widgets, welcomed } = usePrefs((p) => p.home);
  const { mode, animation } = usePrefs((p) => p.entrance);
  const locked = !useShell((s) => s.unlocked);
  const empty = useData((s) => !Object.keys(s.items).length && !Object.keys(s.notes).length && !Object.keys(s.resources).length);
  const d = useHomeData();
  const again = useSession((s) => s.home.welcome) && !empty;
  const setup = again || (!welcomed && empty);
  const examples = useData(hasSample);
  useEffect(() => { if (!leaving) setTitle(null); }, [leaving]);
  return (
    <div className="home" data-leaving={leaving ? animation : undefined} inert={leaving} data-anywhere={mode === 'anywhere' || undefined}
      onClick={(e) => { if (mode === 'anywhere' && !(e.target as HTMLElement).closest('button, input, a, .widget, .welcome, [role=dialog]') && e.currentTarget.contains(e.target as Node)) enter(); }}>
      <header className="home-top"><Wordmark size={34} /><span className="grow" />
        {!locked && <Button variant="ghost" icon={Settings2} onClick={() => openSettings('home')}>Customize</Button>}
        {mode === 'pin' && !locked && <Button variant="ghost" icon={Lock} onClick={() => goHome(true)}>Lock</Button>}
      </header>
      <main className={cx('home-main', locked && 'locked')}>
        <Hero locked={locked} />
        {!locked && (setup ? <Welcome again={again} /> : <div className="home-side">{examples && <p className="example-strip"><span>You’re looking at an example semester.</span><button type="button" className="link-btn" onClick={() => void removeExamples()}>Remove examples</button></p>}<div className="widgets">{rows(widgets.filter((w) => w.on).map((w) => w.id)).map((w) => <div key={w.id} className={cx('w-slot', w.full && 'wide')}><Widget id={w.id} d={d} /></div>)}</div></div>)}
      </main>
      <PinDialog />
    </div>
  );
}
