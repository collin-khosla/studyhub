// Measures how the built app feels with a lot in it: 2,000 tasks, 500 notes, 500 resources, 60 repeating events.
// Usage: npm run build && npm run perf   (BASE=http://localhost:4317/ uses a running preview server)
import { preview } from 'vite';
import { chromium } from '@playwright/test';

const server = process.env.BASE ? null : await preview({ preview: { port: 4321 }, logLevel: 'error' });
const base = process.env.BASE ?? server.resolvedUrls.local[0];
const browser = await chromium.launch({ channel: process.env.CHANNEL });
const rows = [];

async function run(label, slowdown) {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, bypassCSP: true /* The steps below are run as text, which the app's own policy forbids. */ })).newPage();
  await page.goto(base);
  await page.getByRole('button', { name: /example/ }).click();
  await page.waitForTimeout(600);
  // Copies of real example records, so every field is what the app itself writes.
  await page.evaluate(async () => {
    const db = await new Promise((ok, no) => { const r = indexedDB.open('studyhub'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const all = (t) => new Promise((ok) => { const r = db.transaction(t).objectStore(t).getAll(); r.onsuccess = () => ok(r.result); });
    const [items, notes, resources] = await Promise.all(['items', 'notes', 'resources'].map(all));
    const task = items.find((i) => i.title.startsWith('Problem set')), event = items.find((i) => i.repeat && i.title === 'Biology lecture');
    const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
    const tx = db.transaction(['items', 'notes', 'resources'], 'readwrite');
    const words = 'enzyme river treaty sonnet vector prism essay theorem market orbit'.split(' ');
    const at = (i) => words[i % words.length];
    for (let i = 0; i < 2000; i++) tx.objectStore('items').put({ ...task, id: `t${i}`, sample: false, title: `${at(i)} task ${i}`, start: null, end: i % 9 ? day((i % 120) - 30) : null, size: 'SML'[i % 3], completedAt: i % 4 === 0 ? Date.now() - i * 1e6 : null, location: '' });
    for (let i = 0; i < 60; i++) tx.objectStore('items').put({ ...event, id: `e${i}`, sample: false, title: `${at(i)} class ${i}`, location: `Hall ${i}`, repeat: { ...event.repeat, freq: i % 3 ? 'weekly' : 'daily', weekdays: [] } });
    for (let i = 0; i < 500; i++) { const text = Array.from({ length: 600 }, (_, k) => at(i * 7 + k * 3 + (k % 11))).join(' '); tx.objectStore('notes').put({ ...notes[0], id: `n${i}`, sample: false, title: `${at(i)} note ${i}`, text, content: { type: 'doc', content: Array.from({ length: 12 }, (_, k) => ({ type: 'paragraph', content: [{ type: 'text', text: text.slice(k * 300, k * 300 + 300) || 'x' }] })) } }); }
    for (let i = 0; i < 500; i++) tx.objectStore('resources').put({ ...resources[0], id: `r${i}`, sample: false, name: `${at(i)} link ${i}` });
    await new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
    db.close();
    sessionStorage.setItem('studyhub.entered', '1');
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: slowdown });
  const note = (name, ms) => rows.push({ run: label, step: name, ms: Math.round(ms) });
  // From the click to the frame that shows the result.
  const timed = async (name, act, done, times = 3) => {
    const all = [];
    for (let i = 0; i < times; i++) {
      all.push(await page.evaluate(async ([a, d, n]) => {
        const paint = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
        const t = performance.now();
        new Function('n', a)(n);
        do await paint(); while (!new Function('n', `return ${d}`)(n) && performance.now() - t < 15000);
        return performance.now() - t;
      }, [act, done, i]));
      await page.waitForTimeout(250);
    }
    note(name, all.sort((a, b) => a - b)[Math.floor(all.length / 2)]);
  };

  await page.goto(`${base}#/todo`);
  await page.addInitScript(() => { const look = () => { if (document.querySelector('.task')) window.shown = performance.now(); else requestAnimationFrame(look); }; look(); });
  await page.reload();
  await page.waitForFunction(() => window.shown);
  note('Reload until To-Do is showing', await page.evaluate(() => window.shown));
  await page.waitForTimeout(2500);
  const app = (name) => `[...document.querySelectorAll('nav[aria-label="Apps"] button')].find((b) => b.getAttribute('aria-label') === '${name}' || b.textContent.trim() === '${name}').click()`;
  const open = async (name, sel) => { await timed(`Open ${name}`, app(name), `document.querySelector('${sel}')`, 1); await page.waitForTimeout(300); };
  for (const [name, sel] of [['Calendar', '.month-grid .ev'], ['Course Archive', '.card'], ['MyNotes', '.note-row'], ['Insights', '.insights, .ins'], ['To-Do', '.task']]) await open(name, sel).catch(() => {});
  await timed('Tick off a task (until it shows as done)', "window.k = document.querySelector('.task:not(.done) [role=checkbox]').getAttribute('aria-label'); document.querySelector('.task:not(.done) [role=checkbox]').click()", "document.querySelector('.task:not(.done):not(.leaving) [role=checkbox]').getAttribute('aria-label') !== window.k");
  const type = "const i = document.activeElement, v = ['enz','sonn','river t'][n]; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true }));";
  await page.keyboard.press('ControlOrMeta+k');
  await page.waitForTimeout(400);
  await timed('Search everything', type, "document.querySelector('[role=option] mark')?.textContent.toLowerCase() === ['enz','sonn','river'][n]");
  await page.keyboard.press('Escape');
  await open('Calendar', '.month-grid .ev');
  await timed('Next month', "window.h = document.querySelector('.cal h1').textContent; document.querySelector('[aria-label=\"Next\"]').click()", "document.querySelector('.cal h1').textContent !== window.h");
  await timed('Week view and back', "document.querySelectorAll('.cal [role=radio]')[n % 2 ? 0 : 1].click()", "document.querySelector(n % 2 ? '.month-grid .ev' : '.tg-body')");
  await open('MyNotes', '.note-row');
  await timed('Open a note', "document.querySelectorAll('.note-row')[n * 3 + 1].click(); window.w = document.querySelectorAll('.note-row strong')[n * 3 + 1].textContent", "document.querySelector('.note-title')?.value === window.w");
  await page.locator('.ProseMirror').click();
  await page.evaluate(() => { window.gaps = []; let last = performance.now(); const f = (t) => { window.gaps.push(t - last); last = t; requestAnimationFrame(f); }; requestAnimationFrame(f); });
  for (let i = 0; i < 90; i++) await page.keyboard.type('a', { delay: 25 });
  await page.waitForTimeout(700);
  note('Longest pause while typing a note', Math.max(...(await page.evaluate(() => window.gaps.slice(3)))));
  if (slowdown === 1) note('Memory in use (MB)', (await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576);
  await page.context().close();
}
await run('this computer', 1);
await run('4x slower', 4);
console.log(`${browser.browserType().name()} ${browser.version()}, ${process.platform}`);
const steps = [...new Set(rows.map((r) => r.step))];
console.table(Object.fromEntries(steps.map((s) => [s, Object.fromEntries(rows.filter((r) => r.step === s).map((r) => [r.run, r.ms]))])));
await browser.close();
await server?.close();
process.exit(0);
