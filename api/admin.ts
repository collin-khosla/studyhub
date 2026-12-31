import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Sign-in for the Creator & Admin Console.
 *
 * One handler, given a standard Request and returning a Response, so the deployed function and the
 * local server (server/vite-admin.ts) run exactly the same code. It is all in this one file because
 * every file in api/ becomes a function of its own.
 *
 *   GET  /api/admin                  who am I: signed in or not, and until when
 *   POST /api/admin?action=login     { password } → sets the session cookie
 *   POST /api/admin?action=renew     moves the idle limit, called while the console is in use
 *   POST /api/admin?action=logout    clears the cookie
 *   GET  /api/admin?action=status    about this deployment. Needs a session.
 *
 * A session is a signed cookie and nothing is stored on the server. It holds only times and a random
 * number. StudyHub's own data never comes here: it stays in each person's browser.
 */
export const IDLE = 15 * 60_000;
export const LONGEST = 8 * 3_600_000;
const MAX_BODY = 2048;
const MIN_SECRET = 32;
/** Shorter than this still works, because it is the owner's choice, but the console says so once signed in. */
const SHORT_PASSWORD = 12;

export interface AdminEnv {
  STUDYHUB_ADMIN_PASSWORD?: string;
  STUDYHUB_ADMIN_SESSION_SECRET?: string;
  VERCEL_ENV?: string; VERCEL_REGION?: string; VERCEL_GIT_COMMIT_SHA?: string; VERCEL_GIT_COMMIT_REF?: string;
}
export interface AdminOptions {
  env: () => AdminEnv;
  /** Sends the cookie over HTTPS only. Off for local development, where there is no HTTPS. */
  secure: boolean;
  now?: () => number;
  /** How long a wrong password takes to answer. */
  delay?: number;
}
type Problem = 'missing' | 'placeholder' | 'secret';

/** The example values must never work, or a copied .env.example would be an open door. */
const isPlaceholder = (v: string) => /^(replace[-_ ]?me|change[-_ ]?me|example|placeholder|<.*>)$/i.test(v);
/** Why sign-in can't be offered, or null when it is set up properly. Says which kind of problem, never a value. */
export const problemWith = (env: AdminEnv): Problem | null => {
  const password = env.STUDYHUB_ADMIN_PASSWORD?.trim(), secret = env.STUDYHUB_ADMIN_SESSION_SECRET?.trim();
  if (!password || !secret) return 'missing';
  if (isPlaceholder(password) || isPlaceholder(secret)) return 'placeholder';
  return secret.length < MIN_SECRET || password === secret ? 'secret' : null;
};

const sha = (v: string) => createHash('sha256').update(v).digest();
/** Hashing first gives both sides one length, so the time taken says nothing about the password. */
const same = (a: string, b: string) => timingSafeEqual(sha(a), sha(b));

interface Session { /** Signed in at. */ i: number; /** Idle limit. */ e: number; /** Makes each one different. */ n: string }
/** Derived from both values, so changing either the password or the secret ends every session. */
const keyOf = (env: AdminEnv) => createHmac('sha256', env.STUDYHUB_ADMIN_SESSION_SECRET!.trim()).update('studyhub-admin-session:v1:').update(sha(env.STUDYHUB_ADMIN_PASSWORD!.trim())).digest();
const sign = (body: string, env: AdminEnv) => createHmac('sha256', keyOf(env)).update(body).digest('base64url');
const seal = (s: Session, env: AdminEnv) => { const body = Buffer.from(JSON.stringify(s)).toString('base64url'); return `${body}.${sign(body, env)}`; };
const open = (token: string | null, env: AdminEnv, now: number): Session | null => {
  const [body, mac, extra] = token?.split('.') ?? [];
  if (!body || !mac || extra !== undefined || !same(mac, sign(body, env))) return null;
  try {
    const s = JSON.parse(Buffer.from(body, 'base64url').toString()) as Session;
    return typeof s.i === 'number' && typeof s.e === 'number' && now < s.e && now < s.i + LONGEST && s.i <= now + 60_000 ? s : null;
  } catch { return null; }
};

const FREE_TRIES = 5, FIRST_WAIT = 30_000, LONGEST_WAIT = 15 * 60_000;
/** Counts wrong passwords per address. Kept in memory, so each running copy of the function counts on its own. */
class Attempts {
  private readonly by = new Map<string, { count: number; until: number; at: number }>();
  wait(who: string, now: number) { return Math.max(0, (this.by.get(who)?.until ?? 0) - now); }
  fail(who: string, now: number) {
    for (const [k, v] of this.by) if (now - v.at > 3_600_000) this.by.delete(k);
    if (this.by.size > 5000) this.by.clear();
    const count = (this.by.get(who)?.count ?? 0) + 1;
    this.by.set(who, { count, at: now, until: count < FREE_TRIES ? 0 : now + Math.min(LONGEST_WAIT, FIRST_WAIT * 2 ** (count - FREE_TRIES)) });
  }
  clear(who: string) { this.by.delete(who); }
}

const readBody = async (request: Request): Promise<unknown> => {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY || !request.body) return null;
  const parts: Uint8Array[] = [];
  let size = 0;
  for (const reader = request.body.getReader(); ;) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((size += value.length) > MAX_BODY) { void reader.cancel(); return null; }
    parts.push(value);
  }
  try { return JSON.parse(Buffer.concat(parts).toString()); } catch { return null; }
};

/**
 * Whether a request that changes something came from StudyHub's own page. The cookie is already
 * SameSite=Strict. This also stops another site from signing someone in or out.
 */
const fromOwnPage = (request: Request) => {
  const h = request.headers;
  const site = h.get('sec-fetch-site');
  if (site && site !== 'same-origin') return false;
  let origin: string;
  try { origin = new URL(h.get('origin') ?? '').host; } catch { return false; }
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? new URL(request.url).host;
  return origin === host && h.get('x-studyhub-admin') === '1' && (h.get('content-type') ?? '').startsWith('application/json');
};

export function createAdminHandler({ env: readEnv, secure, now = Date.now, delay = 400 }: AdminOptions) {
  const attempts = new Attempts();
  const cookie = secure ? '__Host-studyhub_admin' : 'studyhub_admin';
  const setCookie = (value: string, seconds: number) => `${cookie}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${secure ? '; Secure' : ''}`;
  const reply = (status: number, body: Record<string, unknown>, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Cookie', ...headers } });
  const cookieOf = (request: Request) => request.headers.get('cookie')?.split(/;\s*/).find((c) => c.startsWith(`${cookie}=`))?.slice(cookie.length + 1) ?? null;
  /** Set by Vercel's edge, which overwrites anything a visitor sends. Locally everyone is the same person. A home gets a whole IPv6 /64, so that counts as one. */
  const addressOf = (request: Request) => {
    const ip = request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'local';
    return ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip;
  };
  const signedIn = (s: Session) => ({ signedIn: true, configured: true, idleUntil: s.e, endsAt: s.i + LONGEST, now: now() });
  const start = (s: Session, env: AdminEnv) => reply(200, signedIn(s), { 'Set-Cookie': setCookie(seal(s, env), Math.max(1, Math.round((s.e - now()) / 1000))) });

  return async function handle(request: Request): Promise<Response> {
    const action = new URL(request.url).searchParams.get('action') ?? 'session';
    const wants = { session: 'GET', status: 'GET', login: 'POST', renew: 'POST', logout: 'POST' }[action];
    if (!wants) return reply(404, { error: 'unknown' });
    if (request.method !== wants) return reply(405, { error: 'method' }, { Allow: wants });
    if (wants === 'POST' && !fromOwnPage(request)) return reply(403, { error: 'origin' });
    // Always possible, so nobody is kept signed in by a broken setup.
    if (action === 'logout') return reply(200, { signedIn: false }, { 'Set-Cookie': setCookie('', 0) });

    const env = readEnv();
    // Fails closed: without a password and a secret there is nothing to sign in to.
    const problem = problemWith(env);
    if (problem) return reply(503, { error: 'unconfigured', problem, configured: false, signedIn: false });

    const t = now();
    if (action === 'login') {
      const who = addressOf(request);
      const body = await readBody(request);
      // Asked after reading and just before comparing, so sending many at once doesn't buy extra tries.
      const wait = attempts.wait(who, now());
      if (wait) return reply(429, { error: 'wait', seconds: Math.ceil(wait / 1000) }, { 'Retry-After': String(Math.ceil(wait / 1000)) });
      const given = body && typeof body === 'object' && 'password' in body ? body.password : null;
      if (typeof given !== 'string' || !same(given.trim(), env.STUDYHUB_ADMIN_PASSWORD!.trim())) {
        attempts.fail(who, t);
        await new Promise((r) => setTimeout(r, delay));
        return reply(401, { error: 'password', signedIn: false });
      }
      attempts.clear(who);
      return start({ i: t, e: t + IDLE, n: randomBytes(12).toString('base64url') }, env);
    }

    const session = open(cookieOf(request), env, t);
    if (action === 'session') return session ? reply(200, signedIn(session)) : reply(200, { signedIn: false, configured: true });
    if (!session) return reply(401, { error: 'signed-out', signedIn: false }, { 'Set-Cookie': setCookie('', 0) });
    if (action === 'renew') return start({ ...session, e: Math.min(t + IDLE, session.i + LONGEST) }, env);
    return reply(200, {
      environment: env.VERCEL_ENV ?? 'local', region: env.VERCEL_REGION ?? null, commit: env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null, branch: env.VERCEL_GIT_COMMIT_REF ?? null,
      node: process.version, sessionMinutes: IDLE / 60_000, longestHours: LONGEST / 3_600_000, secureCookie: secure, shortPassword: env.STUDYHUB_ADMIN_PASSWORD!.trim().length < SHORT_PASSWORD,
    });
  };
}

/** What Vercel runs. The cookie needs HTTPS everywhere except under `vercel dev`. */
export default { fetch: createAdminHandler({ env: () => process.env, secure: process.env.VERCEL_ENV !== 'development' }) };
