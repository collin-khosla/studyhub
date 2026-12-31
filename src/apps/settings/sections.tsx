import { Monitor, Moon, Pin, PinOff, RotateCcw, Sun } from 'lucide-react';
import { useState } from 'react';
import { APP_IDS, setPref, usePrefs, type Preferences } from '@/core/preferences';
import { EFFORT, LEAD_DAYS, SIZE_LABEL } from '@/core/services/priority';
import { makePin, pinSupported, validPin } from '@/core/services/pin';
import { setSession } from '@/core/state/session';
import { useTypes } from '@/core/store';
import type { Size } from '@/core/types';
import { familyOf, modesOf } from '@/core/themes';
import { restoreThemeDefaults, ThemeGallery } from '@/features/ThemeGallery';
import { WIDGETS } from '@/home/widgets';
import { APPS } from '@/shell/apps';
import { togglePin } from '@/shell/Dock';
import { setOverlay, useShell } from '@/shell/shellStore';
import { AppIcon, Button, ColorPicker, cx, Dialog, Field, IconButton, Input, Segmented, Select, SizeGlyph, SizePicker, SortableList, toast, Toggle, Wordmark } from '@/ui';
import { usePwa } from '@/shell/pwa';
import { Group, Row, Switch } from './Row';

const set = setPref;
const opts = <T extends string>(o: Record<T, string>) => (Object.keys(o) as T[]).map((value) => ({ value, label: o[value] }));

/** Type, spacing and motion. Also shown in the Creator console, as the same settings. */
export function Reading() {
  const a = usePrefs((p) => p.appearance);
  const put = (patch: Partial<Preferences['appearance']>) => set('appearance', patch);
  return (
    <>
      <Group title="Text and spacing">
        <Row label="Interface font" hint="Atkinson and Lexend are designed to be easier to read"><Select label="Interface font" value={a.font} onChange={(font) => font && put({ font })} options={opts({ schibsted: 'Schibsted Grotesk', atkinson: 'Atkinson Hyperlegible', lexend: 'Lexend', system: 'System font' })} /></Row>
        <Row label="Notes font"><Segmented label="Notes font" value={a.noteFont} onChange={(noteFont) => put({ noteFont })} options={opts({ sans: 'Same as interface', serif: 'Serif', mono: 'Mono' })} /></Row>
        <Row label="Text size"><Segmented label="Text size" value={String(a.textScale)} onChange={(v) => put({ textScale: Number(v) })} options={[['0.92', 'Small'], ['1', 'Default'], ['1.1', 'Large'], ['1.2', 'Larger']].map(([value, label]) => ({ value, label }))} /></Row>
        <Row label="Density" hint="How much fits on screen"><Segmented label="Density" value={a.density} onChange={(density) => put({ density })} options={opts({ compact: 'Compact', cozy: 'Cozy', roomy: 'Roomy' })} /></Row>
      </Group>
      <Group title="Motion"><Row label="Animations" hint="Reduced keeps every feature and drops the movement"><Segmented label="Animations" value={a.motion} onChange={(motion) => put({ motion })} options={opts({ system: 'Match system', full: 'Full', reduced: 'Reduced' })} /></Row></Group>
    </>
  );
}

export function Appearance() {
  const a = usePrefs((p) => p.appearance);
  const put = (patch: Partial<Preferences['appearance']>) => set('appearance', patch);
  const family = familyOf(a.family);
  const own = a.accentMode === 'theme';
  return (
    <>
      <Group title="Theme" about="A theme changes the whole workspace at once. Preview one to walk around in it first; nothing is kept until you say so.">
        <ThemeGallery />
        {modesOf(a.family).length > 1 && <Row label="Light or dark" hint="System follows your device, including any schedule it has"><Segmented label="Light or dark" value={a.theme} onChange={(theme) => put({ theme })} options={[{ value: 'light', label: 'Light', icon: Sun }, { value: 'dark', label: 'Dark', icon: Moon }, { value: 'system', label: 'System', icon: Monitor }]} /></Row>}
        <Row label="Contrast" hint="High makes text, edges and focus stronger in any theme"><Segmented label="Contrast" value={a.contrast} onChange={(contrast) => put({ contrast })} options={opts({ system: 'Match system', standard: 'Standard', high: 'High' })} /></Row>
        <Row label="Accent color" hint={own ? `Used for buttons, selection and focus. This one comes with ${family.name}.` : 'Used for buttons, selection and focus. Yours stays when you change themes.'} stack>
          <ColorPicker label="Accent color" value={own ? family.accent : a.accent} onChange={(accent) => put({ accent, accentMode: 'custom' })} />
          {!own && <button type="button" className="link-btn" onClick={() => put({ accentMode: 'theme' })}>Use the theme’s own accent</button>}
        </Row>
        <Row label="Desk pattern" hint="The background behind your apps"><Segmented label="Desk pattern" value={a.backdrop} onChange={(backdrop) => put({ backdrop })} options={opts({ plain: 'Plain', grid: 'Graph', dots: 'Dots', ruled: 'Ruled' })} /></Row>
        <div className="set-actions"><Button size="sm" icon={RotateCcw} onClick={() => restoreThemeDefaults()}>Reset theme</Button></div>
      </Group>
      <Reading />
    </>
  );
}

export function Workspace() {
  const w = usePrefs((p) => p.workspace);
  const put = (patch: Partial<Preferences['workspace']>) => set('workspace', patch);
  const landing = [{ value: 'last' as const, label: 'Where I left off' }, ...APP_IDS.filter((a) => a !== 'exam').map((a) => ({ value: a, label: APPS[a].name }))];
  return (
    <>
      <Group title="Dock">
        <Row label="Position"><Segmented label="Dock position" value={w.dock} onChange={(dock) => put({ dock })} options={opts({ left: 'Left', bottom: 'Bottom', right: 'Right' })} /></Row>
        <Row label="Icon size"><Segmented label="Icon size" value={w.dockSize} onChange={(dockSize) => put({ dockSize })} options={opts({ small: 'Small', medium: 'Medium', large: 'Large' })} /></Row>
        <Switch label="Show app names" checked={w.dockLabels} onChange={(dockLabels) => put({ dockLabels })} />
      </Group>
      <Group title="Apps" about="Drag to rearrange. Pinned apps stay in the dock; the rest are in All apps.">
        <SortableList items={w.appOrder} idOf={(a) => a} nameOf={(a) => APPS[a].name} onReorder={(appOrder) => put({ appOrder })}>
          {(id) => <><AppIcon id={id} size={30} muted={id === 'exam'} /><span className="truncate">{APPS[id].name}{id === 'exam' && <span className="muted"> · coming soon</span>}</span><span className="grow" /><IconButton small icon={w.pinned.includes(id) ? Pin : PinOff} fill={w.pinned.includes(id)} aria-pressed={w.pinned.includes(id)} label={w.pinned.includes(id) ? `Unpin ${APPS[id].name}` : `Pin ${APPS[id].name}`} onClick={() => togglePin(id)} /></>}
        </SortableList>
      </Group>
      <Group title="Navigation">
        <Row label="Open to" hint="The first app you see after entering"><Select label="Open to" value={w.landing} onChange={(landing) => landing && put({ landing })} options={landing} /></Row>
        <Switch label="Show the clock" checked={w.showClock} onChange={(showClock) => put({ showClock })} />
        <Switch label="Single-key shortcuts" hint="Turn off if you use speech input or press keys by accident" checked={w.singleKeys} onChange={(singleKeys) => put({ singleKeys })} />
        <Row label="Keyboard shortcuts"><Button size="sm" onClick={() => setOverlay('shortcuts')}>See the list</Button></Row>
      </Group>
    </>
  );
}

export function HomePrefs() {
  const name = usePrefs((p) => p.profile.name);
  const { widgets, affirmation } = usePrefs((p) => p.home);
  return (
    <>
      <Group title="Greeting">
        <Row label="Your name" hint="Shown only on your home screen"><Input aria-label="Your name" value={name} maxLength={60} autoComplete="given-name" onChange={(e) => set('profile', { name: e.target.value })} /></Row>
        <Switch label="Daily line" hint="A short thought under the greeting" checked={affirmation} onChange={(v) => set('home', { affirmation: v })} />
      </Group>
      <Group title="Widgets" about="Turn widgets on or off, and drag them into the order you like.">
        <SortableList items={widgets} idOf={(w) => w.id} nameOf={(w) => WIDGETS[w.id].name} onReorder={(next) => set('home', { widgets: next })}>
          {(w) => <><Toggle label={`Show ${WIDGETS[w.id].name}`} checked={w.on} onChange={(on) => set('home', { widgets: widgets.map((x) => (x.id === w.id ? { ...x, on } : x)) })} /><span className={cx('widget-name', !w.on && 'muted')}><span>{WIDGETS[w.id].name}</span><small>{WIDGETS[w.id].about}</small></span></>}
        </SortableList>
      </Group>
    </>
  );
}

function PinSetup({ close }: { close: () => void }) {
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    if (!validPin(pin)) return setError('Use 4 to 8 digits.');
    if (pin !== again) return setError('The two PINs don’t match.');
    set('entrance', { pin: await makePin(pin), mode: 'pin' });
    useShell.setState({ unlocked: true });
    close();
    toast('PIN set. You’ll be asked for it next time.');
  };
  const digits = (fn: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => { fn(e.target.value.replace(/\D/g, '')); setError(null); };
  return (
    <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div className="dialog-body stack">
        <Field label="New PIN" hint="4 to 8 digits">{(id, d) => <Input id={id} aria-describedby={d} autoFocus type="password" inputMode="numeric" autoComplete="new-password" maxLength={8} value={pin} onChange={digits(setPin)} />}</Field>
        <Field label="Repeat PIN" error={error}>{(id, d) => <Input id={id} aria-describedby={d} type="password" inputMode="numeric" autoComplete="new-password" maxLength={8} value={again} onChange={digits(setAgain)} />}</Field>
      </div>
      <footer className="dialog-foot"><Button variant="ghost" onClick={close}>Cancel</Button><Button variant="primary" type="submit" disabled={!pin || !again}>Set PIN</Button></footer>
    </form>
  );
}
export function Entrance() {
  const e = usePrefs((p) => p.entrance);
  const [setup, setSetup] = useState(false);
  const modes = [['button', 'Button', 'Select Enter StudyHub to go in.'], ['anywhere', 'Press anywhere', 'Any empty part of the home screen takes you in.'], ['hold', 'Hold to enter', 'Press and hold for a moment. A quick press offers a plain button.'], ['pin', 'PIN', 'Hides your home screen until you type a short PIN.']] as const;
  return (
    <>
      <Group title="How you enter">
        <div className="choices" role="radiogroup" aria-label="How you enter">{modes.map(([v, l, about]) => (
          <button key={v} type="button" role="radio" aria-checked={e.mode === v} disabled={v === 'pin' && !pinSupported()} onClick={() => (v === 'pin' && !e.pin ? setSetup(true) : set('entrance', { mode: v }))}><strong>{l}</strong><small>{about}</small></button>
        ))}</div>
        {e.pin && <Row label="PIN" hint="Set on this browser"><Button size="sm" onClick={() => setSetup(true)}>Change</Button><Button size="sm" variant="ghost" onClick={() => { set('entrance', { pin: null, mode: e.mode === 'pin' ? 'button' : e.mode }); toast('PIN removed'); }}>Remove</Button></Row>}
        <p className="notice-box">A PIN keeps casual eyes off a shared computer. It isn’t account security: your data isn’t encrypted, and anyone who can use this browser profile can get to it.</p>
      </Group>
      <Group title="Transition"><Row label="Entering animation"><Segmented label="Entering animation" value={e.animation} onChange={(animation) => set('entrance', { animation })} options={opts({ unfold: 'Unfold', fade: 'Fade', none: 'None' })} /></Row></Group>
      <Dialog open={setup} onClose={() => setSetup(false)} title={e.pin ? 'Change your PIN' : 'Set a PIN'} width={400}>{setup && <PinSetup close={() => setSetup(false)} />}</Dialog>
    </>
  );
}

export function CalendarPrefs() {
  const c = usePrefs((p) => p.calendar);
  const types = useTypes();
  const put = (patch: Partial<Preferences['calendar']>) => set('calendar', patch);
  return (
    <>
      <Group title="Dates and times">
        <Row label="Week starts on"><Segmented label="Week starts on" value={String(c.weekStart)} onChange={(v) => put({ weekStart: Number(v) })} options={opts({ 6: 'Saturday', 0: 'Sunday', 1: 'Monday' })} /></Row>
        <Row label="Time format"><Segmented label="Time format" value={c.timeFormat} onChange={(timeFormat) => put({ timeFormat })} options={[{ value: '12', label: '5:30 PM' }, { value: '24', label: '17:30' }]} /></Row>
        <Row label="Day begins at" hint="Where the week and day views scroll to"><Select label="Day begins at" value={String(c.dayStart)} onChange={(v) => v && put({ dayStart: Number(v) })} options={Array.from({ length: 13 }, (_, h) => ({ value: String(h), label: c.timeFormat === '24' ? `${String(h).padStart(2, '0')}:00` : `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}` }))} /></Row>
        <Switch label="Show week numbers" checked={c.weekNumbers} onChange={(weekNumbers) => put({ weekNumbers })} />
      </Group>
      <Group title="Display">
        <Row label="Default view"><Segmented label="Default view" value={c.view} onChange={(view) => { put({ view }); setSession('calendar', { view: null }); }} options={opts({ month: 'Month', week: 'Week', day: 'Day', agenda: 'Agenda' })} /></Row>
        <Row label="Color items by" hint="Change the colors themselves in Subjects and types"><Segmented label="Color items by" value={c.colorBy} onChange={(colorBy) => put({ colorBy })} options={opts({ subject: 'Subject', type: 'Type' })} /></Row>
        <Switch label="Show completed work" checked={c.showDone} onChange={(showDone) => put({ showDone })} />
        <Row label="New items start as"><Select label="New items start as" value={types.some((t) => t.id === c.defaultType) ? c.defaultType : null} onChange={(defaultType) => defaultType && put({ defaultType })} options={types.map((t) => ({ value: t.id, label: t.name }))} /></Row>
      </Group>
    </>
  );
}

export function TodoPrefs() {
  const t = usePrefs((p) => p.todo);
  const put = (patch: Partial<Preferences['todo']>) => set('todo', patch);
  return (
    <>
      <Group title="Smart priority" about="Each task earns up to 100 points: some for how close the deadline is, some for how much work it needs. Select a task to see its score.">
        <Row label="What matters more"><Segmented label="What matters more" value={t.weighting} onChange={(weighting) => put({ weighting })} options={opts({ deadline: 'Deadline', balanced: 'Balanced', workload: 'Workload' })} /></Row>
        <div className="lead-table"><table><caption>How early each size starts to climb</caption><thead><tr><th scope="col">Size</th><th scope="col">Lead time</th><th scope="col">Counts as</th></tr></thead><tbody>{(['S', 'M', 'L'] as Size[]).map((s) => <tr key={s}><th scope="row"><SizeGlyph size={s} />{SIZE_LABEL[s]}</th><td>{LEAD_DAYS[s] === 1 ? '1 day' : `${LEAD_DAYS[s]} days`}</td><td>{EFFORT[s]}</td></tr>)}</tbody></table></div>
      </Group>
      <Group title="List">
        <Row label="Sort by"><Select label="Sort by" value={t.sort} onChange={(sort) => sort && put({ sort })} options={opts({ smart: 'Smart priority', due: 'Due date', size: 'Size', title: 'Title', created: 'Newest first' })} /></Row>
        <Row label="Group by"><Select label="Group by" value={t.group} onChange={(group) => group && put({ group })} options={opts({ time: 'When it’s due', subject: 'Subject', type: 'Type', none: 'No groups' })} /></Row>
        <Row label="Size for new tasks"><SizePicker value={t.defaultSize} onChange={(defaultSize) => put({ defaultSize })} label="Size for new tasks" /></Row>
        <Switch label="Show completed tasks" checked={t.showDone} onChange={(showDone) => put({ showDone })} />
      </Group>
    </>
  );
}

export function Alerts() {
  const f = usePrefs((p) => p.focus);
  const n = usePrefs((p) => p.notifications);
  const supported = typeof Notification !== 'undefined';
  // The browser's own setting has the last word, and it can change while this page is closed.
  const blocked = supported && Notification.permission === 'denied';
  const ask = async (on: boolean) => {
    if (!on) return set('notifications', { system: false });
    const p = await Notification.requestPermission();
    set('notifications', { system: p === 'granted' });
    if (p === 'granted') return;
    toast(p === 'denied' ? 'The browser is blocking notifications. Allow them for this site in the browser’s settings, then try again.' : 'Notifications stay off until you allow them.', { tone: 'error' });
  };
  const minutes = (list: number[]) => list.map((m) => ({ value: String(m), label: m ? `${m} min before` : 'When it starts' }));
  const around = (list: number[], v: number) => minutes([...new Set([...list, v])].sort((a, b) => a - b));
  const lengths = (list: number[], v: number) => around(list, v).map((o) => ({ ...o, label: `${o.value} min` }));
  return (
    <>
      <Group title="Focus timer">
        <Row label="Focus length"><Select label="Focus length" value={String(f.work)} onChange={(v) => v && set('focus', { work: Number(v) })} options={lengths([15, 20, 25, 30, 45, 50, 60, 90], f.work)} /></Row>
        <Row label="Short break"><Select label="Short break" value={String(f.short)} onChange={(v) => v && set('focus', { short: Number(v) })} options={lengths([3, 5, 10, 15], f.short)} /></Row>
        <Row label="Long break"><Select label="Long break" value={String(f.long)} onChange={(v) => v && set('focus', { long: Number(v) })} options={lengths([10, 15, 20, 30], f.long)} /></Row>
        <Switch label="Start the next one by itself" checked={f.autoStart} onChange={(autoStart) => set('focus', { autoStart })} />
        <Switch label="Play a chime" hint="When a session or break ends" checked={f.chime} onChange={(chime) => set('focus', { chime })} />
      </Group>
      <Group title="Reminders">
        <Switch label="System notifications" hint={!supported ? 'This browser doesn’t offer them.' : blocked ? 'Blocked by the browser. Allow notifications for this site in the browser’s settings first.' : 'For events and timed deadlines coming up, and finished focus sessions. They only work while StudyHub is open.'} disabled={!supported} checked={n.system && Notification.permission === 'granted'} onChange={(v) => void ask(v)} />
        <Row label="Remind me" hint="About events and appointments that have a start time, and work due at a set time. Any one of them can have its own reminder instead."><Select label="Remind me" value={String(n.lead)} onChange={(v) => v && set('notifications', { lead: Number(v) })} options={around([0, 5, 10, 15, 30, 60], n.lead)} /></Row>
        <Switch label="Remind me to back up" hint="About once a month" checked={n.backup} onChange={(backup) => set('notifications', { backup })} />
      </Group>
    </>
  );
}

export function About() {
  const { offlineReady, canInstall, install, installed } = usePwa();
  return (
    <>
      <div className="about-mark"><Wordmark size={42} /><p className="muted">Version {__APP_VERSION__}{__BUILD__.commit && ` (${__BUILD__.commit})`}</p></div>
      <Group title="Install"><Row label={installed ? 'Installed' : 'Use StudyHub as an app'} hint={installed ? 'You’re using the installed app.' : canInstall ? 'Opens in its own window, without browser tabs.' : 'In Safari on a Mac, choose File, then Add to Dock. On iPhone or iPad, use Share, then Add to Home Screen. In Chrome or Edge, look for Install in the address bar. Firefox on a computer can’t install it.'}>{canInstall && <Button size="sm" variant="primary" onClick={() => void install()}>Install</Button>}</Row>
        <Row label="Offline use" hint={offlineReady ? 'Ready. Every app, note and stored file works without a connection. Web links still need one.' : 'Gets ready after the first visit to the published app. It isn’t active in development.'}><span className={cx('chip', offlineReady && 'good')}>{offlineReady ? 'Ready' : 'Not ready'}</span></Row></Group>
      <Group title="Privacy"><div className="set-prose"><p>Everything you create is stored in this browser, on this device. StudyHub has no accounts, no ads and no tracking, and it never uploads your work.</p><p>One small thing does run on a server: it checks the password for the Creator & Admin Console. It never sees your assignments, notes or files, and nothing else here uses it.</p><p>That also means clearing this site’s data in your browser deletes it. Export a backup from Data and backup now and then, and before changing computers.</p></div></Group>
      <Group title="Not here yet"><div className="set-prose"><p><strong>Exam Line</strong>, an exam planner, is still being built and can’t be opened. <strong>Accounts and sync between devices</strong> aren’t available. To move to another device, export a backup and import it there.</p></div></Group>
    </>
  );
}
