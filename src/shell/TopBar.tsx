import { Bell, CheckCheck, Pause, Play, Plus, Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { fmt, fmtTime } from '@/core/dates';
import { usePrefs } from '@/core/preferences';
import { clock, isIdle, pause, PHASE_LABEL, remaining, start, useTimer } from '@/core/state/focusTimer';
import { useNow } from '@/core/state/now';
import { useStorage } from '@/core/store';
import { createMenu } from '@/features/create';
import { Button, cx, Empty, IconButton, Menu, MOD, Popover } from '@/ui';
import { dismissNotices, useNotices } from './notices';
import { goHome, openApp, setOverlay } from './shellStore';

export function useTicking(active: boolean) {
  const [, force] = useState(0);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => force((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [active]);
}

function FocusChip() {
  const s = useTimer();
  useTicking(s.running);
  if (isIdle(s)) return null;
  return (
    <div className={cx('focus-chip', s.running && 'on')}>
      <button type="button" onClick={() => openApp('focus')} aria-label={`${PHASE_LABEL[s.phase]}, ${clock(remaining(s))} left. Open Focus`}><span>{PHASE_LABEL[s.phase]}</span><b className="num">{clock(remaining(s))}</b></button>
      <button type="button" aria-label={s.running ? 'Pause timer' : 'Resume timer'} onClick={s.running ? pause : start}>{s.running ? <Pause size={14} fill="currentColor" aria-hidden /> : <Play size={14} fill="currentColor" aria-hidden />}</button>
    </div>
  );
}

function Notices() {
  const list = useNotices();
  const [open, setOpen] = useState(false);
  const urgent = list.some((n) => n.tone === 'alert');
  return (
    <Popover open={open} onOpenChange={setOpen} align="end" className="notices" label="Notifications" trigger={
      <button type="button" className="icon-btn bell" aria-label={list.length ? `Notifications, ${list.length} new` : 'Notifications'}><Bell size={18} aria-hidden />{!!list.length && <span className={cx('badge num', urgent && 'alert')}>{list.length > 9 ? '9+' : list.length}</span>}</button>
    }>
      <header><h2>Notifications</h2>{!!list.length && <Button size="sm" variant="ghost" icon={CheckCheck} onClick={() => dismissNotices(list.map((n) => n.id))}>Clear all</Button>}</header>
      {list.length ? (
        <ul>{list.map((n) => (
          <li key={n.id}>
            <button type="button" className="notice" onClick={() => { setOpen(false); n.open(); }}><i className={n.tone} aria-hidden /><span><strong>{n.title}</strong><small>{n.detail}</small></span></button>
            <IconButton small icon={X} label={`Dismiss ${n.title}`} onClick={() => dismissNotices([n.id])} />
          </li>
        ))}</ul>
      ) : <Empty icon={Bell} title="You’re all caught up">Deadlines, exams, events and appointments show up here as they get close.</Empty>}
    </Popover>
  );
}

/** Saving is normally too quick to notice. It is only mentioned when it takes a moment. */
function SaveState() {
  const busy = useStorage((s) => s.pending > 0);
  const [slow, setSlow] = useState(false);
  useEffect(() => { if (!busy) return; const t = setTimeout(() => setSlow(true), 700); return () => { clearTimeout(t); setSlow(false); }; }, [busy]);
  return <span role="status" className="saving">{busy && slow && 'Saving…'}</span>;
}

export function TopBar() {
  const { today, time } = useNow();
  const showClock = usePrefs((p) => p.workspace.showClock);
  const mode = usePrefs((p) => p.calendar.timeFormat);
  return (
    <header className="topbar">
      <button type="button" className="searchbar" onClick={() => setOverlay('search')}><Search size={16} aria-hidden /><span>Search everything</span><kbd>{MOD} K</kbd></button>
      <div className="topbar-right">
        <SaveState />
        <FocusChip />
        <Menu items={createMenu()}><Button variant="primary" icon={Plus} className="new-btn" aria-label="New"><span>New</span></Button></Menu>
        <Notices />
        {showClock && <button type="button" className="topclock num" onClick={() => goHome()}><b>{fmtTime(time, mode)}</b> <span>{fmt(today, { weekday: 'short', month: 'short', day: 'numeric' })}</span><span className="sr-only">, go to home screen</span></button>}
      </div>
    </header>
  );
}
