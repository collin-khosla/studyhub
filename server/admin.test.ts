import { describe, expect, it } from 'vitest';
import deployed, { createAdminHandler, IDLE, LONGEST, problemWith, type AdminEnv } from '../api/admin';

const PASSWORD = 'correct horse battery staple', SECRET = 'k'.repeat(20) + 'v'.repeat(20);
const GOOD: AdminEnv = { STUDYHUB_ADMIN_PASSWORD: PASSWORD, STUDYHUB_ADMIN_SESSION_SECRET: SECRET };
const HOST = 'studyhub.example';

function setup({ env = GOOD, secure = true }: { env?: AdminEnv; secure?: boolean } = {}) {
  const state = { env, now: Date.UTC(2026, 0, 5, 12), cookie: '' };
  const handle = createAdminHandler({ env: () => state.env, secure, now: () => state.now, delay: 0 });
  const ask = async (action: string, { method, body, headers = {}, ip = '203.0.113.7', cookie = state.cookie }: { method?: string; body?: unknown; headers?: Record<string, string | null>; ip?: string; cookie?: string } = {}) => {
    const post = !['session', 'status'].includes(action);
    const all: Record<string, string | null> = { host: HOST, 'x-real-ip': ip, cookie: cookie || null, ...(post && { origin: `https://${HOST}`, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', 'x-studyhub-admin': '1' }), ...headers };
    const r = await handle(new Request(`https://${HOST}/api/admin?action=${action}`, { method: method ?? (post ? 'POST' : 'GET'), headers: Object.fromEntries(Object.entries(all).filter((e): e is [string, string] => e[1] !== null)), body: post ? (typeof body === 'string' ? body : JSON.stringify(body ?? {})) : undefined }));
    const set = r.headers.get('set-cookie');
    if (set) state.cookie = /Max-Age=0\b/.test(set) ? '' : set.split(';')[0];
    const text = await r.text();
    return { status: r.status, body: JSON.parse(text) as Record<string, unknown>, text, set, headers: r.headers };
  };
  return { state, ask, login: (password = PASSWORD, o = {}) => ask('login', { body: { password }, ...o }) };
}

describe('signing in', () => {
  it('accepts the configured password and starts a session', async () => {
    const s = setup();
    const r = await s.login();
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ signedIn: true, idleUntil: s.state.now + IDLE, endsAt: s.state.now + LONGEST });
    expect((await s.ask('session')).body.signedIn).toBe(true);
  });
  it.each(['', 'wrong', PASSWORD.toUpperCase(), `${PASSWORD}x`, PASSWORD.slice(0, -1)])('refuses %j and sets no cookie', async (password) => {
    const s = setup();
    const r = await s.login(password);
    expect([r.status, r.body.error, r.set]).toEqual([401, 'password', null]);
    expect((await s.ask('session')).body.signedIn).toBe(false);
  });
  it.each([['a list', [PASSWORD]], ['a number', { password: 5 }], ['nothing', null], ['broken JSON', '{"password":'], ['far too much', { password: PASSWORD, pad: 'x'.repeat(4000) }]])('refuses %s', async (_, body) => {
    expect((await setup().ask('login', { body })).status).toBe(401);
  });
  it('keeps the cookie away from scripts, other sites and plain HTTP', async () => {
    const { set } = await setup().login();
    for (const part of ['__Host-studyhub_admin=', 'HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) expect(set).toContain(part);
    expect(set).not.toContain('Domain');
    const local = await setup({ secure: false }).login();
    expect(local.set).toMatch(/^studyhub_admin=.*HttpOnly/);
    expect(local.set).not.toContain('Secure');
  });
  it('never sends back the password, the secret or anything made from them', async () => {
    const s = setup();
    const answers = [await s.login('wrong'), await s.login(), await s.ask('session'), await s.ask('status'), await s.ask('renew'), await s.ask('logout')];
    for (const a of answers) {
      expect(a.text).not.toContain(PASSWORD);
      expect(a.text).not.toContain(SECRET);
      expect(a.headers.get('cache-control')).toBe('no-store');
      expect(Buffer.from(a.set?.split(/[=.]/)[1] ?? '', 'base64url').toString()).not.toMatch(/horse|kkkk/);
    }
  });
});

describe('without a proper setup nobody gets in', () => {
  it.each<[string, AdminEnv, string]>([
    ['nothing is set', {}, 'missing'], ['the password is missing', { STUDYHUB_ADMIN_SESSION_SECRET: SECRET }, 'missing'], ['the secret is missing', { STUDYHUB_ADMIN_PASSWORD: PASSWORD }, 'missing'],
    ['they are blank', { STUDYHUB_ADMIN_PASSWORD: '  ', STUDYHUB_ADMIN_SESSION_SECRET: '  ' }, 'missing'], ['they are the example values', { STUDYHUB_ADMIN_PASSWORD: 'replace-me', STUDYHUB_ADMIN_SESSION_SECRET: 'replace-me' }, 'placeholder'],
    ['the secret is short', { ...GOOD, STUDYHUB_ADMIN_SESSION_SECRET: 'short' }, 'secret'], ['both are the same', { STUDYHUB_ADMIN_PASSWORD: SECRET, STUDYHUB_ADMIN_SESSION_SECRET: SECRET }, 'secret'],
  ])('when %s', async (_, env, problem) => {
    expect(problemWith(env)).toBe(problem);
    const s = setup({ env });
    for (const r of [await s.login(env.STUDYHUB_ADMIN_PASSWORD ?? ''), await s.ask('session'), await s.ask('status'), await s.ask('renew')]) {
      expect([r.status, r.body.signedIn, r.body.problem, r.set]).toEqual([503, false, problem, null]);
    }
  });
  it('a session from before ends when the values go missing', async () => {
    const s = setup();
    await s.login();
    s.state.env = {};
    expect((await s.ask('status')).status).toBe(503);
  });
  it('the deployed function refuses too', async () => {
    const before = { ...process.env };
    delete process.env.STUDYHUB_ADMIN_PASSWORD;
    delete process.env.STUDYHUB_ADMIN_SESSION_SECRET;
    const r = await deployed.fetch(new Request('https://x.example/api/admin'));
    process.env = before;
    expect([r.status, await r.json()]).toEqual([503, { error: 'unconfigured', problem: 'missing', configured: false, signedIn: false }]);
  });
});

describe('a session ends', () => {
  it('after 15 minutes without use', async () => {
    const s = setup();
    await s.login();
    s.state.now += IDLE - 1;
    expect((await s.ask('status')).status).toBe(200);
    s.state.now += 1;
    expect((await s.ask('session')).body.signedIn).toBe(false);
    expect((await s.ask('renew')).status).toBe(401);
  });
  it('later while it is used, but never past 8 hours', async () => {
    const s = setup();
    await s.login();
    const from = s.state.now;
    while (s.state.now + IDLE - 1000 < from + LONGEST) { s.state.now += IDLE - 1000; expect((await s.ask('renew')).status).toBe(200); }
    s.state.now = from + LONGEST;
    expect((await s.ask('renew')).status).toBe(401);
  });
  it('on logout, which clears the cookie', async () => {
    const s = setup();
    await s.login();
    const r = await s.ask('logout');
    expect(r.set).toMatch(/^__Host-studyhub_admin=;.*Max-Age=0/);
    expect((await s.ask('status')).status).toBe(401);
  });
  it('when the password or the secret changes', async () => {
    for (const change of [{ STUDYHUB_ADMIN_PASSWORD: 'another password' }, { STUDYHUB_ADMIN_SESSION_SECRET: 'z'.repeat(40) }]) {
      const s = setup();
      await s.login();
      s.state.env = { ...GOOD, ...change };
      expect((await s.ask('status')).status).toBe(401);
    }
  });
});

describe('protection', () => {
  it('status needs a session, and a made-up or altered cookie is not one', async () => {
    const s = setup();
    expect((await s.ask('status')).status).toBe(401);
    await s.login();
    const [name, value] = s.state.cookie.split(/=(.*)/s), [body, mac] = value.split('.');
    const longer = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), e: s.state.now + LONGEST })).toString('base64url');
    for (const bad of ['x', body, `${body}.`, `.${mac}`, `${longer}.${mac}`, `${body}.${mac}.x`, `${body}.${mac.slice(0, -2)}`]) expect((await s.ask('status', { cookie: `${name}=${bad}` })).status).toBe(401);
    expect((await s.ask('status', { cookie: `other=1; ${name}=${value}` })).status).toBe(200);
  });
  it.each<[string, Record<string, string | null>]>([
    ['another site', { origin: 'https://evil.example' }], ['no origin', { origin: null }], ['an origin of null', { origin: 'null' }], ['a cross-site request', { 'sec-fetch-site': 'cross-site' }],
    ['a neighboring subdomain', { 'sec-fetch-site': 'same-site' }], ['a plain form', { 'content-type': 'text/plain' }], ['no app header', { 'x-studyhub-admin': null }],
  ])('refuses a change from %s', async (_, headers) => {
    const s = setup();
    for (const action of ['login', 'renew', 'logout']) expect((await s.ask(action, { body: { password: PASSWORD }, headers })).status).toBe(403);
  });
  it('refuses the wrong method and unknown actions', async () => {
    const s = setup();
    expect((await s.ask('session', { method: 'DELETE' })).status).toBe(405);
    expect((await s.ask('__proto__')).status).not.toBe(200);
    expect((await s.ask('reset')).status).toBe(404);
  });
  it('makes someone who keeps guessing wait, even with the right password', async () => {
    const s = setup();
    for (let i = 0; i < 5; i++) expect((await s.login(`guess ${i}`)).status).toBe(401);
    const held = await s.login();
    expect([held.status, held.body.seconds, held.headers.get('retry-after')]).toEqual([429, 30, '30']);
    expect((await s.login(PASSWORD, { ip: '198.51.100.4' })).status).toBe(200);
    s.state.now += 30_000;
    expect((await s.login('guess 6')).status).toBe(401);
    expect((await s.login()).body.seconds).toBe(60);
    s.state.now += 60_000;
    expect((await s.login()).status).toBe(200);
  });
  it('sending many guesses at once does not buy more of them', async () => {
    const s = setup();
    const all = await Promise.all(Array.from({ length: 40 }, (_, i) => s.login(`guess ${i}`)));
    expect(all.filter((r) => r.status === 401)).toHaveLength(5);
  });
});
