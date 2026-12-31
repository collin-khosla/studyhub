import { create } from 'zustand';
import { SPACE } from '../env';
import { logAdmin } from './adminLog';

/**
 * Whether the Creator console is open. The server decides: it checks the password and sets a cookie
 * that scripts can't read. This only remembers its answer, and the password is never kept.
 *
 * What the console then does happens in this browser, to this browser's data. So the lock keeps the
 * console out of the way of ordinary use, and protects what the server itself answers. It can't keep
 * someone who controls this browser away from the data in it.
 */
export type AdminPhase = 'checking' | 'locked' | 'unlocked' | /** The server has no password set. */ 'unconfigured' | /** There is no server part at this address. */ 'unavailable' | 'offline';
interface AdminState { phase: AdminPhase; /** Idle and absolute limits, on this device's clock. */ idleUntil: number; endsAt: number; problem: string | null; expired: boolean }
export const useAdmin = create<AdminState>()(() => ({ phase: 'checking', idleUntil: 0, endsAt: 0, problem: null, expired: false }));

interface Answer { status: number; body: Record<string, unknown> }
const call = async (action: string, body?: unknown): Promise<Answer | 'offline' | 'unavailable'> => {
  try {
    const post = action !== 'session' && action !== 'status';
    const r = await fetch(`${import.meta.env.BASE_URL}api/admin?action=${action}`, {
      method: post ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      ...(post && { headers: { 'Content-Type': 'application/json', 'X-StudyHub-Admin': '1' }, body: JSON.stringify(body ?? {}) }),
    });
    // A host without the function answers with a page or an error of its own.
    if (!r.headers.get('content-type')?.includes('application/json')) return 'unavailable';
    return { status: r.status, body: (await r.json()) as Record<string, unknown> };
  } catch { return navigator.onLine ? 'unavailable' : 'offline'; }
};

const channel = typeof BroadcastChannel !== 'undefined' && typeof window !== 'undefined' ? new BroadcastChannel(`${SPACE}-admin`) : null;
const lock = (expired = false) => useAdmin.setState({ phase: 'locked', idleUntil: 0, endsAt: 0, problem: null, expired });
const take = (a: Answer | 'offline' | 'unavailable'): AdminPhase => {
  if (typeof a === 'string') { useAdmin.setState({ phase: a }); return a; }
  if (a.status === 503 && a.body.error === 'unconfigured') { useAdmin.setState({ phase: 'unconfigured', problem: String(a.body.problem ?? '') }); return 'unconfigured'; }
  if (a.body.signedIn === true && typeof a.body.idleUntil === 'number') {
    // The limits are set by the server's clock, which may differ from this one.
    const skew = Date.now() - Number(a.body.now);
    useAdmin.setState({ phase: 'unlocked', idleUntil: a.body.idleUntil + skew, endsAt: Number(a.body.endsAt) + skew, problem: null, expired: false });
    return 'unlocked';
  }
  lock();
  return 'locked';
};

export const checkAdmin = async () => take(await call('session'));
/** Null when it worked, otherwise what to tell the person. */
export async function signIn(password: string): Promise<string | null> {
  const a = await call('login', { password });
  if (a === 'offline') return 'You’re offline. The password is checked by the server, so this needs a connection.';
  if (a === 'unavailable') return 'The sign-in service didn’t answer. Try again in a moment.';
  if (a.status === 401) return 'That isn’t the administrator password.';
  if (a.status === 429) { const s = Number(a.body.seconds) || 30; return `Too many tries. Wait ${s < 90 ? `${s} seconds` : `${Math.ceil(s / 60)} minutes`}, then try again.`; }
  if (take(a) !== 'unlocked') return 'Signing in didn’t work. Reload the page and try again.';
  logAdmin('unlock');
  channel?.postMessage('changed');
  return null;
}
export async function signOut() {
  const a = await call('logout');
  lock();
  logAdmin('lock');
  channel?.postMessage('changed');
  // Offline, the cookie can't be cleared from here. It still runs out by itself.
  return typeof a !== 'string';
}
/** Asks the server again and moves the idle limit. Run before anything that can't be undone, so an expired session can't do it. */
export async function confirmAdmin(): Promise<boolean> {
  const a = await call('renew');
  // A lost connection doesn't end a session early, but it doesn't confirm one either.
  if (typeof a === 'string') return false;
  return take(a) === 'unlocked';
}
/** Locks the screen once the limit has passed, even if nothing asks the server. */
export const expireAdmin = () => {
  const s = useAdmin.getState();
  if (s.phase === 'unlocked' && Date.now() >= Math.min(s.idleUntil, s.endsAt)) { lock(true); logAdmin('expire'); }
};
export interface Deployment { environment: string; region: string | null; commit: string | null; branch: string | null; node: string; sessionMinutes: number; longestHours: number; secureCookie: boolean; shortPassword: boolean }
export const deployment = async (): Promise<Deployment | null> => { const a = await call('status'); return typeof a !== 'string' && a.status === 200 ? (a.body as unknown as Deployment) : null; };

if (channel) channel.onmessage = () => void checkAdmin();
