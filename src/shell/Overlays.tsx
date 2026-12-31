import { Columns2, Pin, PinOff } from 'lucide-react';
import { useState } from 'react';
import { usePrefs } from '@/core/preferences';
import { createSaved } from '@/core/services/records';
import { newItem } from '@/features/itemActions';
import { QuickAdd } from '@/features/QuickAdd';
import { AppIcon, Button, Dialog, IconButton, MOD, Segmented, Textarea, toast } from '@/ui';
import { APPS } from './apps';
import { togglePin } from './Dock';
import { openApp, openNote, openTask, setOverlay, showOnCalendar, useShell } from './shellStore';

const close = () => setOverlay(null);

function Launcher() {
  const { appOrder, pinned } = usePrefs((p) => p.workspace);
  const panes = useShell((s) => s.panes);
  return (
    <ul className="launcher">
      {appOrder.map((id) => {
        const app = APPS[id];
        const soon = app.status === 'experimental';
        return (
          <li key={id} data-soon={soon || undefined}>
            <button type="button" className="launch" onClick={() => openApp(id)}>
              <AppIcon id={id} size={62} muted={soon} />
              <strong>{app.name}</strong>
              <span>{soon ? <span className="chip">Experimental</span> : app.tagline}</span>
            </button>
            <div className="launch-tools">
              {!soon && !panes.includes(id) && <IconButton small icon={Columns2} label={`Open ${app.name} beside`} className="desktop-only" onClick={() => openApp(id, true)} />}
              <IconButton small icon={pinned.includes(id) ? PinOff : Pin} label={pinned.includes(id) ? `Remove ${app.name} from dock` : `Keep ${app.name} in dock`} onClick={() => togglePin(id)} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** A half-written note is still here if the box is closed by accident. */
let captured = '';
function Capture() {
  const [note, setNote] = useState(captured);
  const [kind, setKind] = useState<'task' | 'note'>(captured ? 'note' : 'task');
  const saveNote = async () => {
    const text = note.trim();
    if (!text) return;
    const [first, ...rest] = text.split('\n');
    const body = rest.join('\n').trim();
    const content = body ? { type: 'doc', content: body.split('\n').map((t) => ({ type: 'paragraph', ...(t && { content: [{ type: 'text', text: t }] }) })) } : null;
    const n = await createSaved('notes', { title: first.slice(0, 300), content, text: body });
    if (!n) return;
    captured = '';
    close();
    toast('Note added', { action: { label: 'Open', run: () => openNote(n.id) } });
  };
  return (
    <div className="dialog-body capture">
      <Segmented label="What to capture" value={kind} onChange={setKind} options={[{ value: 'task', label: 'Task or event' }, { value: 'note', label: 'Note' }]} />
      {kind === 'task' ? (
        <QuickAdd large autoFocus onMore={(d) => { close(); newItem(d); }}
          onAdded={(i, keep) => { if (!keep) close(); toast(`Added “${i.title}”`, { action: { label: 'Show', run: () => (i.startTime ? showOnCalendar(i.end) : openTask(i.id)) } }); }} />
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); void saveNote(); }}>
          <Textarea autoFocus rows={5} aria-label="Note" placeholder="The first line becomes the title." value={note} onChange={(e) => { setNote(e.target.value); captured = e.target.value; }} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void saveNote(); }} />
          <div className="quick-foot"><p className="muted"><kbd>{MOD}</kbd> <kbd>↵</kbd> to save</p><Button variant="primary" type="submit" disabled={!note.trim()}>Save note</Button></div>
        </form>
      )}
    </div>
  );
}

const KEYS: [string, [string, string][]][] = [
  ['Anywhere', [[`${MOD} K`, 'Search everything'], ['Q', 'Quick capture'], ['N', 'New assignment'], ['P', 'New appointment'], ['E', 'New event'], ['?', 'Show this list'], ['Esc', 'Close what’s open']]],
  ['Go to an app', [['G C', 'Calendar'], ['G T', 'To-Do'], ['G A', 'Course Archive'], ['G N', 'MyNotes'], ['G F', 'Focus'], ['G I', 'Insights'], ['G S', 'Settings'], ['G H', 'Home']]],
  ['Calendar', [['T', 'Jump to today'], ['← →', 'Previous or next'], ['M W D A', 'Switch view']]],
];
export const ShortcutList = () => (
  <div className="shortcuts">
    {KEYS.map(([group, rows]) => (
      <section key={group}><h3>{group}</h3><dl>{rows.map(([k, what]) => <div key={k}><dt>{k.split(' ').map((x) => <kbd key={x}>{x}</kbd>)}</dt><dd>{what}</dd></div>)}</dl></section>
    ))}
    <p className="muted">Single-key shortcuts can be turned off in Settings, under Workspace.</p>
  </div>
);

export function OverlayHosts() {
  const overlay = useShell((s) => s.overlay);
  return (
    <>
      <Dialog open={overlay === 'launcher'} onClose={close} title="Apps" width={760}><div className="dialog-body"><Launcher /></div></Dialog>
      <Dialog open={overlay === 'capture'} onClose={close} title="Quick capture" width={580}><Capture /></Dialog>
      <Dialog open={overlay === 'shortcuts'} onClose={close} title="Keyboard shortcuts" width={620}><div className="dialog-body"><ShortcutList /></div></Dialog>
      <Dialog open={overlay === 'examline'} onClose={close} width={430} className="examline" title="Oops! Exam Line is still under construction."
        description="Your personal AI-powered examination planner is currently being developed. Check back in a future update!"
        footer={<Button variant="primary" onClick={close}>Got it</Button>}>
        <div className="examline-art" aria-hidden><AppIcon id="exam" size={92} muted /></div>
      </Dialog>
    </>
  );
}
