import { create } from 'zustand';
import { storageKey } from '../env';
import { prefs } from '../preferences';
import { build } from '../services/records';
import { commit, get } from '../store';
import type { ID } from '../types';

/**
 * The timer stores when a phase ends rather than counting down, so it stays
 * accurate through refreshes, sleeping laptops and throttled background tabs.
 */
export type Phase = 'work' | 'short' | 'long';
interface TimerState {
  phase: Phase;
  round: number;
  running: boolean;
  endsAt: number;
  /** Milliseconds left while paused. */
  left: number;
  /** Length of this phase, fixed when it was set up. */
  total: number;
  itemId: ID | null;
  subjectId: ID | null;
}
const KEY = storageKey('timer');
const lengthOf = (phase: Phase) => prefs().focus[phase] * 60_000;
const fresh = (phase: Phase = 'work', round = 1) => ({ phase, round, running: false, endsAt: 0, left: lengthOf(phase), total: lengthOf(phase) });
const stored = (): TimerState | null => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as TimerState | null;
    if (s && ['work', 'short', 'long'].includes(s.phase) && [s.left, s.endsAt, s.total, s.round].every(Number.isFinite) && s.total > 0) return s;
  } catch { /* Start fresh. */ }
  return null;
};
export const useTimer = create<TimerState>()(() => stored() ?? { ...fresh(), itemId: null, subjectId: null });
useTimer.subscribe((s) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* Not essential. */ } });
/** There is one timer. Starting, pausing or finishing it in one tab does the same in the others. */
export const followOtherTabs = () => {
  const sync = (e: StorageEvent) => { const s = e.key === KEY && stored(); if (s) useTimer.setState(s); };
  window.addEventListener('storage', sync);
  return () => window.removeEventListener('storage', sync);
};

export const remaining = (s: TimerState, now = Date.now()) => (s.running ? Math.max(0, s.endsAt - now) : s.left);
export const isIdle = (s: TimerState) => !s.running && s.left === s.total;
export const clock = (ms: number) => {
  const sec = Math.ceil(ms / 1000);
  return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
};
export const PHASE_LABEL: Record<Phase, string> = { work: 'Focus', short: 'Short break', long: 'Long break' };

const log = (s: TimerState, workedMs: number, endedAt: number, id?: ID) => {
  const minutes = Math.round(workedMs / 60_000);
  if (s.phase !== 'work' || minutes < 1 || (id && get('sessions', id))) return;
  const session = build('sessions', { itemId: s.itemId, subjectId: s.subjectId ?? get('items', s.itemId)?.subjectId ?? null, startedAt: endedAt - workedMs, minutes, plannedMinutes: Math.round(s.total / 60_000) });
  void commit([{ op: 'put', table: 'sessions', value: id ? { ...session, id } : session }]).catch(() => {});
};
const nextPhase = (s: TimerState): [Phase, number] =>
  s.phase !== 'work' ? ['work', s.phase === 'long' ? 1 : s.round + 1] : s.round >= prefs().focus.rounds ? ['long', s.round] : ['short', s.round];

export const start = () => useTimer.setState((s) => ({ running: true, endsAt: Date.now() + (s.left || s.total) }));
export const pause = () => useTimer.setState((s) => ({ running: false, left: remaining(s) }));
/** Moves on early, keeping any focused minutes already worked. */
export const skip = () => {
  const s = useTimer.getState();
  log(s, s.total - remaining(s), Date.now());
  useTimer.setState(fresh(...nextPhase(s)));
};
export const reset = () => {
  const s = useTimer.getState();
  log(s, s.total - remaining(s), Date.now());
  useTimer.setState(fresh());
};
export const focusOn = (itemId: ID | null, subjectId: ID | null = null) => useTimer.setState({ itemId, subjectId });

/** Picks up changed interval lengths, but never alters a phase that is under way. */
export const syncLengths = () => { const s = useTimer.getState(); if (isIdle(s)) useTimer.setState(fresh(s.phase, s.round)); };

/** Call regularly. Returns the phase that just finished, if any. */
export function tickTimer(now = Date.now()): Phase | null {
  const s = useTimer.getState();
  if (!s.running || now < s.endsAt) return null;
  // Another tab got here first. Take its state instead of finishing, logging and ringing twice.
  const theirs = stored();
  if (theirs && (theirs.endsAt !== s.endsAt || theirs.phase !== s.phase || !theirs.running)) { useTimer.setState(theirs); return null; }
  // Named after its end, so two tabs that finish in the same instant write the same record.
  log(s, s.total, s.endsAt, `focus-${s.endsAt}`);
  const next = fresh(...nextPhase(s));
  // After a long absence, wait for the person instead of starting a phase nobody asked for.
  const auto = prefs().focus.autoStart && now - s.endsAt < 60_000;
  useTimer.setState(auto ? { ...next, running: true, endsAt: s.endsAt + next.total } : next);
  return s.phase;
}
export function chime() {
  try {
    const ctx = new AudioContext();
    for (const [i, f] of [523.25, 659.25, 783.99].entries()) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t = ctx.currentTime + i * 0.16;
      osc.frequency.value = f;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.12, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 1);
    }
    setTimeout(() => void ctx.close(), 2000);
  } catch { /* Sound is optional. */ }
}
