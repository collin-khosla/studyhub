import { ChevronDown, Minus, Pause, Play, Plus, RotateCcw, SkipForward, Trash2 } from 'lucide-react';
import { useMemo, type CSSProperties } from 'react';
import { addDays, fmtRelative, nowTime, fmtTime } from '@/core/dates';
import { setPref, usePrefs, type Preferences } from '@/core/preferences';
import { buildTasks, compareTasks } from '@/core/services/priority';
import { fmtMinutes, minutesIn, sessionDay } from '@/core/services/stats';
import { clock, focusOn, isIdle, pause, PHASE_LABEL, remaining, reset, skip, start, useTimer } from '@/core/state/focusTimer';
import { useNow } from '@/core/state/now';
import { useData, useItems, useSessions, useSubjects } from '@/core/store';
import type { FocusSession } from '@/core/types';
import { removeRecords } from '@/features/itemActions';
import { useTicking } from '@/shell/TopBar';
import { openTask } from '@/shell/shellStore';
import { Button, cx, Digits, Dot, Empty, IconButton, Menu, Toggle } from '@/ui';
import './focus.css';

const TICKS = 72;
/** A ring of ticks that fills like a clock hand sweeping, readable at a glance from across a desk. */
function Dial({ progress, children }: { progress: number; children: React.ReactNode }) {
  return (
    <div className="dial">
      <svg viewBox="0 0 200 200" aria-hidden>
        {Array.from({ length: TICKS }, (_, i) => <line key={i} x1="100" y1={i % 6 ? 8 : 5} x2="100" y2="18" className={cx(i / TICKS < progress && 'on')} transform={`rotate(${(i * 360) / TICKS} 100 100)`} />)}
      </svg>
      <div>{children}</div>
    </div>
  );
}

const Stepper = ({ label, value, unit, set, min, max, step = 5 }: { label: string; value: number; unit: string; set: (n: number) => void; min: number; max: number; step?: number }) => {
  // Moves to the next multiple of the step, so 25 → 30, and 1 → 5 rather than 6.
  const to = (dir: 1 | -1) => set(Math.min(max, Math.max(min, dir > 0 ? Math.floor(value / step) * step + step : Math.ceil(value / step) * step - step)));
  return (
    <div className="stepper"><span>{label}</span><IconButton small icon={Minus} label={`Less ${label.toLowerCase()}`} disabled={value <= min} onClick={() => to(-1)} /><b>{value}{unit && <small> {unit}</small>}</b><IconButton small icon={Plus} label={`More ${label.toLowerCase()}`} disabled={value >= max} onClick={() => to(1)} /></div>
  );
};

export default function FocusApp() {
  const timer = useTimer();
  useTicking(timer.running);
  const prefs = usePrefs((p) => p.focus);
  const mode = usePrefs((p) => p.calendar.timeFormat);
  const now = useNow();
  const items = useItems(), sessions = useSessions(), subjects = useSubjects();
  const types = useData((s) => s.itemTypes), itemMap = useData((s) => s.items);
  const tasks = useMemo(() => buildTasks(items, types, now).filter((t) => !t.done).sort(compareTasks('smart')), [items, types, now]);
  const left = remaining(timer);
  const item = timer.itemId ? itemMap[timer.itemId] : undefined;
  const subject = subjects.find((s) => s.id === timer.subjectId);
  const target = item?.deletedAt === null ? item.title : subject?.name;
  const set = (patch: Partial<Preferences['focus']>) => setPref('focus', patch);
  const history = useMemo(() => {
    const map = new Map<string, FocusSession[]>();
    for (const s of [...sessions].sort((a, b) => b.startedAt - a.startedAt).slice(0, 60)) map.set(sessionDay(s), [...(map.get(sessionDay(s)) ?? []), s]);
    return [...map];
  }, [sessions]);
  const todayMin = minutesIn(sessions, now.today, now.today);
  const weekMin = minutesIn(sessions, addDays(now.today, -6), now.today);

  return (
    <div className="focus">
      <div className={cx('focus-main', timer.phase !== 'work' && 'break')} style={{ '--p': 1 - left / timer.total } as CSSProperties}>
        <h1 className="sr-only">Focus</h1>
        <Menu align="center" items={[{ label: 'Nothing in particular', checked: !target, onSelect: () => focusOn(null) }, 'separator', { heading: 'Tasks' }, ...tasks.slice(0, 8).map((t) => ({ label: t.item.title, node: <Dot color={subjects.find((s) => s.id === t.item.subjectId)?.color} />, checked: timer.itemId === t.item.id, onSelect: () => focusOn(t.item.id, t.item.subjectId) })), 'separator', { heading: 'Subjects' }, ...subjects.map((s) => ({ label: s.name, node: <Dot color={s.color} />, checked: !timer.itemId && timer.subjectId === s.id, onSelect: () => focusOn(null, s.id) }))]}>
          <button type="button" className="focus-target"><span className="truncate">{target ?? 'What are you working on?'}</span><ChevronDown size={16} aria-hidden /></button>
        </Menu>
        <Dial progress={1 - left / timer.total}>
          <span className="phase">{PHASE_LABEL[timer.phase]}</span>
          <strong role="timer" aria-label={`${clock(left)} left`}><Digits>{clock(left)}</Digits></strong>
          <span className="rounds" role="img" aria-label={`Session ${timer.round} of ${prefs.rounds}`}>{Array.from({ length: prefs.rounds }, (_, i) => <i key={i} className={cx(i + 1 < timer.round || (timer.phase !== 'work' && i + 1 <= timer.round) ? 'done' : i + 1 === timer.round && 'now')} />)}</span>
        </Dial>
        <div className="focus-controls">
          <IconButton icon={RotateCcw} label="Start over" disabled={isIdle(timer) && timer.phase === 'work' && timer.round === 1} onClick={reset} />
          <Button variant="primary" size="lg" icon={timer.running ? Pause : Play} onClick={timer.running ? pause : start}>{timer.running ? 'Pause' : isIdle(timer) ? (timer.phase === 'work' ? 'Start focusing' : 'Start break') : 'Resume'}</Button>
          <IconButton icon={SkipForward} label={timer.phase === 'work' ? 'Skip to break' : 'Skip break'} onClick={skip} />
        </div>
        {item?.deletedAt === null && <button type="button" className="link-btn" onClick={() => openTask(item.id)}>Open task</button>}
      </div>
      <aside className="focus-side">
        <dl><div><dt>Today</dt><dd>{fmtMinutes(todayMin)}</dd></div><div><dt>Last 7 days</dt><dd>{fmtMinutes(weekMin)}</dd></div></dl>
        <section><h2>Intervals</h2>
          <Stepper label="Focus" value={prefs.work} unit="min" min={5} max={180} set={(work) => set({ work })} />
          <Stepper label="Short break" value={prefs.short} unit="min" min={1} max={60} step={1} set={(short) => set({ short })} />
          <Stepper label="Long break" value={prefs.long} unit="min" min={5} max={90} set={(long) => set({ long })} />
          <Stepper label="Long break after" value={prefs.rounds} unit={prefs.rounds === 1 ? 'session' : 'sessions'} min={1} max={12} step={1} set={(rounds) => set({ rounds })} />
          <label className="side-toggle"><span>Start the next one by itself</span><Toggle label="Start the next one by itself" checked={prefs.autoStart} onChange={(autoStart) => set({ autoStart })} /></label>
          {!isIdle(timer) && <p className="muted small">New lengths apply from the next session.</p>}
        </section>
        <section><h2>History</h2>
          {history.length ? history.map(([day, list]) => (
            <div key={day} className="hist"><h3>{fmtRelative(day, now.today)}<span className="muted">{fmtMinutes(list.reduce((n, s) => n + s.minutes, 0))}</span></h3>
              <ul>{list.map((s) => { const sub = subjects.find((x) => x.id === s.subjectId); return <li key={s.id}><Dot color={sub?.color} /><span className="truncate">{(s.itemId && itemMap[s.itemId]?.title) || sub?.name || 'Focus session'}</span><small>{fmtTime(nowTime(new Date(s.startedAt)), mode)}</small><b>{s.minutes} min</b><IconButton small icon={Trash2} label="Delete session" onClick={() => removeRecords([{ table: 'sessions', id: s.id }], 'the session')} /></li>; })}</ul></div>
          )) : <Empty title="No sessions yet">Finished sessions are listed here with what you worked on.</Empty>}
        </section>
      </aside>
    </div>
  );
}
