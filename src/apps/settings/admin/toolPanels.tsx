import { Download, FlaskConical, RefreshCw, RotateCcw, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { fmtAgo } from '@/core/dates';
import { SANDBOX } from '@/core/env';
import { clearDefaults, DEFAULTABLE, DEFAULTS, defaults, setDefault, setPref, SITE_DEFAULTS, useLocalDefaults, usePrefs, type DefaultPath, type Preferences } from '@/core/preferences';
import { dropOfflineCopy } from '@/core/services/diagnostics';
import { addDemo } from '@/core/services/demo';
import { saveAs } from '@/core/services/files';
import { fmtLength, LENGTHS } from '@/core/services/schedule';
import { ADMIN_EVENTS, clearAdminLog, logAdmin, useAdminLog } from '@/core/state/adminLog';
import { FLAGS, setFlag, useFlags, type Flag } from '@/core/state/flags';
import { setSession } from '@/core/state/session';
import { saveAll, useTypes } from '@/core/store';
import type { ItemType } from '@/core/types';
import { FAMILIES } from '@/core/themes';
import { ThemeGallery } from '@/features/ThemeGallery';
import { resetDismissed } from '@/shell/notices';
import { ShortcutList } from '@/shell/Overlays';
import { goHome } from '@/shell/shellStore';
import { Button, ColorPicker, confirm, Dialog, Empty, Select, toast, TypeGlyph } from '@/ui';
import { Editor } from '../Academics';
import { Group, Row, Switch } from '../Row';
import { Facts, when } from './parts';

const at = (p: Preferences, path: DefaultPath) => { const [section, key] = path.split('.'); return (p[section as keyof Preferences] as unknown as Record<string, string | number | boolean>)[key]; };

export function ToolsPanel() {
  const flags = useFlags();
  const p = usePrefs(), usual = defaults(useLocalDefaults((s) => s.values));
  const [busy, setBusy] = useState(false);
  const lookForUpdate = async () => {
    const r = await navigator.serviceWorker?.getRegistration(import.meta.env.BASE_URL).catch(() => undefined);
    if (!r) return toast('There’s no offline copy to update yet.');
    try { await r.update(); toast(r.waiting || r.installing ? 'A new version is on its way. You’ll be asked before it’s used.' : 'This is the latest version.'); } catch { toast('The server couldn’t be reached. Try again when you’re online.', { tone: 'error' }); }
  };
  const repairOffline = async () => {
    // Without a connection there would be nothing left to load.
    if (!navigator.onLine) return toast('This needs a connection, because the app is downloaded again.', { tone: 'error' });
    if (!(await confirm({ title: 'Download the app again?', body: 'This throws away the offline copy of StudyHub itself and reloads the page. Your work and settings are stored separately and stay as they are.', action: 'Download again' }))) return;
    await saveAll();
    logAdmin('offline');
    try { await dropOfflineCopy(); } catch { return toast('The browser didn’t allow it.', { tone: 'error' }); }
    location.reload();
  };
  return (
    <>
      <Group title="Experimental features" about="These work, but they may change or go away. They’re off unless you turn them on, and only for this browser.">
        {(Object.keys(FLAGS) as Flag[]).map((f) => <Switch key={f} label={FLAGS[f].name} hint={<><span className="chip warn">Experimental</span> {FLAGS[f].about}</>} checked={flags[f]} onChange={(on) => { setFlag(f, on); logAdmin('flag', `${FLAGS[f].name} ${on ? 'on' : 'off'}`); }} />)}
        <Row label="Exam Line" hint="Still being built. It can’t be turned on, because the part that would plan your exams doesn’t exist yet."><span className="chip">Not available</span></Row>
      </Group>
      <Group title="Test environment" about="A second StudyHub in this browser, with its own database and settings. Nothing you do there can touch your real work.">
        {SANDBOX ? <><Row label="Demo data" hint="600 tasks, events and appointments, and 120 notes, all made up"><Button icon={FlaskConical} disabled={busy} onClick={() => { setBusy(true); void addDemo().then((n) => { logAdmin('demo', `${n} records`); toast(`Added ${n} made-up records`); }, () => toast('The demo data couldn’t be saved.', { tone: 'error' })).finally(() => setBusy(false)); }}>{busy ? 'Adding…' : 'Add demo data'}</Button></Row><p className="notice-box">You’re in the test environment. To empty it, use Reset everything under Data.</p></>
          : <Row label="Open it" hint="Opens in a new tab with a banner across the top, so you always know where you are"><Button icon={FlaskConical} onClick={() => window.open(`${location.pathname}?sandbox#/settings`, '_blank', 'noopener')}>Open the test environment</Button></Row>}
      </Group>
      <Group title="Offline and updates">
        <Row label="Look for an update" hint="StudyHub looks by itself about once an hour"><Button size="sm" icon={RefreshCw} onClick={() => void lookForUpdate()}>Look now</Button></Row>
        <Row label="Repair the offline copy" hint="For when the app looks wrong or won’t update. Your work isn’t part of it."><Button size="sm" onClick={() => void repairOffline()}>Download again</Button></Row>
      </Group>
      <Group title="First use">
        <Row label="Show the welcome again" hint="Goes to Home and shows what a new person sees. Your work stays."><Button size="sm" onClick={() => { setSession('home', { welcome: true }); logAdmin('welcome'); goHome(); }}>Show it</Button></Row>
        <Row label="Bring back dismissed notices" hint="Everything you cleared from the bell shows up again if it still applies"><Button size="sm" onClick={() => { resetDismissed(); toast('Dismissed notices are back'); }}>Bring back</Button></Row>
      </Group>
      <Group title="Configuration" about="Your settings, with the ones that differ from the defaults marked."><Facts rows={DEFAULTABLE.map((path) => { const v = at(p, path); return [FIELDS[path][0], <>{labelOf(path, v)}{v !== at(usual, path) && <span className="chip warn">Changed</span>}</>]; })} /></Group>
      <Group title="Accessibility checks" about="Settings that help are under Appearance and themes. These are quick checks to do by hand. Automated tests cover contrast, labels and keyboard use, but they can’t tell whether StudyHub works well with a screen reader, and that hasn’t been verified.">
        <dl className="by-hand">
          <div><dt>Keyboard only</dt><dd>Put the mouse away. Press Tab through a page: focus should always be visible, and Escape should close whatever is open.</dd></div>
          <div><dt>Zoom</dt><dd>Zoom the browser to 200%. Nothing should be cut off, and pages should scroll in one direction only.</dd></div>
          <div><dt>Screen reader</dt><dd>Turn on VoiceOver or NVDA. Add an appointment, move it, and find it again. Listen for names, times and error messages.</dd></div>
          <div><dt>Less motion</dt><dd>Turn on reduced motion in your system. Everything should still work, without anything sliding or fading.</dd></div>
        </dl>
      </Group>
      <Group title="Keyboard shortcuts"><div className="pad"><ShortcutList /></div></Group>
      <Group title="Build"><Facts rows={[['Version', __APP_VERSION__], ['Commit', __BUILD__.commit], ['Committed', __BUILD__.date ? when(Date.parse(__BUILD__.date)) : null], ['Includes uncommitted changes', __BUILD__.changed ? 'Yes' : 'No'], ['Mode', import.meta.env.MODE], ['Served from', import.meta.env.BASE_URL]]} /></Group>
    </>
  );
}

const named = (o: Record<string, string>) => Object.entries(o);
const FIELDS: Record<DefaultPath, [string, [string, string][]]> = {
  'appearance.family': ['Theme', FAMILIES.map((f) => [f.id, f.name])], 'appearance.theme': ['Light or dark', named({ light: 'Light', dark: 'Dark', system: 'Match system' })],
  'appearance.accentMode': ['Accent', named({ theme: 'The theme’s own', custom: 'A chosen color' })], 'appearance.accent': ['Chosen accent color', []],
  'appearance.contrast': ['Contrast', named({ system: 'Match system', standard: 'Standard', high: 'High' })], 'appearance.density': ['Density', named({ compact: 'Compact', cozy: 'Cozy', roomy: 'Roomy' })],
  'appearance.font': ['Interface font', named({ schibsted: 'Schibsted Grotesk', atkinson: 'Atkinson Hyperlegible', lexend: 'Lexend', system: 'System font' })], 'appearance.textScale': ['Text size', named({ '0.92': 'Small', '1': 'Default', '1.1': 'Large', '1.2': 'Larger' })],
  'appearance.motion': ['Animations', named({ system: 'Match system', full: 'Full', reduced: 'Reduced' })], 'appearance.backdrop': ['Desk pattern', named({ plain: 'Plain', grid: 'Graph', dots: 'Dots', ruled: 'Ruled' })],
  'workspace.dock': ['Dock position', named({ left: 'Left', bottom: 'Bottom', right: 'Right' })], 'workspace.dockSize': ['Dock icon size', named({ small: 'Small', medium: 'Medium', large: 'Large' })], 'workspace.dockLabels': ['App names in the dock', named({ true: 'Shown', false: 'Hidden' })],
  'workspace.landing': ['Opens to', named({ last: 'Where they left off', calendar: 'Calendar', todo: 'To-Do', archive: 'Course Archive', notes: 'MyNotes', focus: 'Focus', insights: 'Insights', settings: 'Settings' })], 'workspace.showClock': ['Clock', named({ true: 'Shown', false: 'Hidden' })],
  'calendar.view': ['Calendar view', named({ month: 'Month', week: 'Week', day: 'Day', agenda: 'Agenda' })], 'calendar.weekStart': ['Week starts on', named({ '0': 'Sunday', '1': 'Monday', '6': 'Saturday' })], 'calendar.timeFormat': ['Time', named({ '12': '12-hour', '24': '24-hour' })],
  'calendar.colorBy': ['Calendar colors', named({ subject: 'By subject', type: 'By type' })], 'calendar.weekNumbers': ['Week numbers', named({ true: 'Shown', false: 'Hidden' })], 'calendar.appointmentLength': ['Length of an appointment', LENGTHS.map((m) => [String(m), fmtLength(m)])],
  'todo.sort': ['To-Do order', named({ smart: 'Smart priority', due: 'Due date', size: 'Size', title: 'Title', created: 'Newest first' })], 'todo.group': ['To-Do groups', named({ time: 'When it’s due', subject: 'Subject', type: 'Type', none: 'No groups' })], 'todo.weighting': ['Priority leans toward', named({ deadline: 'Deadlines', balanced: 'A balance', workload: 'Large tasks' })],
};
const labelOf = (path: DefaultPath, v: string | number | boolean) => FIELDS[path][1].find(([k]) => k === String(v))?.[1] ?? String(v);
/** Back from the text a menu works with to the kind of value the setting has. */
const typed = (path: DefaultPath, v: string) => { const like = at(DEFAULTS, path); return typeof like === 'number' ? Number(v) : typeof like === 'boolean' ? v === 'true' : v; };
const SECTIONS: [string, string][] = [['appearance.', 'Look'], ['calendar.', 'Calendar'], ['workspace.', 'Workspace'], ['todo.', 'To-Do']];

export function DefaultsPanel() {
  const local = useLocalDefaults((s) => s.values), usual = defaults(local), p = usePrefs();
  const types = useTypes();
  const [editing, setEditing] = useState<ItemType | null>(null);
  const changed = Object.keys(local).length;
  const put = (path: DefaultPath, v: string | number | boolean) => { setDefault(path, v); logAdmin('defaults', FIELDS[path][0]); };
  const source = (path: DefaultPath) => (path in local ? 'Set in this browser' : path in SITE_DEFAULTS ? 'Published with this site' : 'StudyHub’s own default');
  const applyToMe = async () => {
    if (!(await confirm({ title: 'Use the defaults yourself?', body: 'Your own theme, calendar, workspace and To-Do settings change to the defaults below. Your name, app order, widgets and all of your work stay.', action: 'Use the defaults' }))) return;
    const before = { appearance: p.appearance, calendar: p.calendar, workspace: p.workspace, todo: p.todo };
    const put = (from: Pick<Preferences, keyof typeof before>) => { for (const path of DEFAULTABLE) { const [s, k] = path.split('.') as [keyof typeof before, string]; setPref(s, { [k]: at(from as Preferences, path) }); } };
    put(usual);
    logAdmin('defaults', 'Applied to own settings');
    toast('You’re using the defaults now', { action: { label: 'Undo', run: () => put(before) } });
  };
  const publish = () => { saveAs(new Blob([`${JSON.stringify({ ...SITE_DEFAULTS, ...local }, null, 2)}\n`], { type: 'application/json' }), 'site-defaults.json'); logAdmin('defaults', 'Exported'); };
  return (
    <>
      <p className="notice-box">Defaults only fill in what hasn’t been chosen yet: a brand-new start in this browser, or after someone resets their preferences. They never change settings you already have. To give every new visitor the same start, download the file below, put it in <code>src/config/</code> and publish StudyHub again.</p>
      <div className="set-actions"><Button size="sm" onClick={() => void applyToMe()}>Use the defaults myself</Button><Button size="sm" icon={Download} onClick={publish}>Download site-defaults.json</Button>
        <Button size="sm" icon={Undo2} disabled={!changed} onClick={() => { const before = { ...local }; clearDefaults(); logAdmin('defaults', 'Cleared'); toast('Defaults are back to how they came', { action: { label: 'Undo', run: () => { for (const [k, v] of Object.entries(before)) setDefault(k as DefaultPath, v); } } }); }}>Clear all {changed > 0 && `(${changed})`}</Button></div>
      <Group title="Default theme"><ThemeGallery look={{ family: usual.appearance.family, theme: usual.appearance.theme }} action="Make default" current="Default" onApply={(l) => { setDefault('appearance.family', l.family); put('appearance.theme', l.theme); }} /></Group>
      {SECTIONS.map(([prefix, title]) => (
        <Group key={prefix} title={title}>{DEFAULTABLE.filter((d) => d.startsWith(prefix) && d !== 'appearance.family' && d !== 'appearance.accent').map((path) => {
          const [label, list] = FIELDS[path], v = at(usual, path), mine = at(p, path);
          return <Row key={path} label={label} hint={`${source(path)}.${mine === v ? '' : ` Yours is set to ${labelOf(path, mine)}.`}`}><Select label={`Default for ${label}`} value={String(v)} onChange={(x) => x && put(path, typed(path, x))} options={(list.some(([k]) => k === String(v)) ? list : [...list, [String(v), String(v)] as [string, string]]).map(([value, l]) => ({ value, label: l }))} /></Row>;
        })}
        {prefix === 'appearance.' && usual.appearance.accentMode === 'custom' && <Row label="Chosen accent color" hint={`${source('appearance.accent')}.`} stack><ColorPicker label="Default accent color" value={usual.appearance.accent} onChange={(v) => put('appearance.accent', v)} /></Row>}</Group>
      ))}
      <Group title="Calendar categories" about="The color and icon of each kind of item. Unlike the defaults above, these belong to your data, so a change shows up everywhere at once.">
        {types.map((t) => <Row key={t.id} label={t.name} hint={t.tracksCompletion ? 'Shows up in To-Do' : 'Calendar only'}><TypeGlyph type={t} size={20} /><Button size="sm" aria-label={`Edit ${t.name}`} onClick={() => setEditing(t)}>Edit</Button></Row>)}
      </Group>
      <Dialog open={!!editing} onClose={() => setEditing(null)} width={460} title="Edit type">{editing && <Editor e={{ kind: 'type', value: editing }} close={() => { setEditing(null); }} saved={() => logAdmin('category')} />}</Dialog>
    </>
  );
}

export function ActivityPanel() {
  const list = useAdminLog((s) => s.list);
  return (
    <Group about="The last 200 things done from the console, stored only on this device. It never holds passwords, sign-in details or anything you wrote, and it stays after a reset.">
      {list.length ? <><ol className="activity">{[...list].reverse().map((e, i) => <li key={`${e.at}${i}`}><span>{ADMIN_EVENTS[e.what]}{e.note && <span className="muted"> · {e.note}</span>}</span><time className="muted num" dateTime={new Date(e.at).toISOString()} title={when(e.at)}>{fmtAgo(e.at)}</time></li>)}</ol>
        <div className="set-actions"><Button size="sm" icon={RotateCcw} onClick={async () => { if (await confirm({ title: 'Clear the activity list?', body: 'Only the list goes. Nothing it describes is undone.', action: 'Clear', danger: true })) clearAdminLog(); }}>Clear</Button></div></> : <Empty title="Nothing yet">What you do here will be listed.</Empty>}
    </Group>
  );
}
