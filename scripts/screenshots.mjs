// Captures every app in both themes at each supported size, for looking at by eye.
// Usage: npm run build && npm run shots -- [folder] [size,size] [app,app]
import { mkdir } from 'node:fs/promises';
import { preview } from 'vite';
import { chromium } from '@playwright/test';

const [out = 'test-results/screens', onlySizes = '', onlyViews = ''] = process.argv.slice(2);
const SIZES = { wide: [1920, 1080], desktop: [1440, 900], laptop: [1280, 800], small: [1024, 768], tablet: [768, 1024], phone: [390, 844], mini: [375, 667] };
const APPS = ['calendar', 'todo', 'archive', 'notes', 'focus', 'insights', 'settings'];
const wanted = (list, name) => !list || list.split(',').includes(name);

// BASE=http://localhost:4317/ uses a preview server that is already running.
const server = process.env.BASE ? null : await preview({ preview: { port: 4319, strictPort: false }, logLevel: 'error' });
const base = process.env.BASE ?? server.resolvedUrls.local[0];
const browser = await chromium.launch();
await mkdir(out, { recursive: true });

async function capture(size, colorScheme) {
  const [width, height] = SIZES[size];
  const context = await browser.newContext({ viewport: { width, height }, colorScheme, hasTouch: width < 800, isMobile: width < 800 });
  const page = await context.newPage();
  const shot = async (name) => { if (wanted(onlyViews, name)) await page.screenshot({ path: `${out}/${size}-${colorScheme}-${name}.png` }); };
  const settled = () => page.waitForTimeout(650);
  await page.goto(base);
  await page.getByRole('button', { name: /Enter StudyHub/ }).waitFor();
  await settled();
  await shot('welcome');
  await page.getByRole('button', { name: /example/ }).click();
  await settled();
  await shot('home');
  await page.getByRole('button', { name: /Enter StudyHub/ }).click();
  await page.locator('.home').waitFor({ state: 'detached' });
  for (const app of APPS) {
    await page.evaluate((a) => { location.hash = `#/${a}`; }, app);
    await settled();
    await shot(app);
  }
  const calendarView = async (name) => {
    await page.evaluate(() => { location.hash = '#/calendar'; });
    await page.locator('.cal').waitFor();
    await page.getByRole('radio', { name }).click();
    await settled();
  };
  await calendarView(/Week|3 days/); await shot('week');
  await calendarView(/^Day$/); await shot('day');
  await calendarView('Agenda'); await shot('agenda');
  await page.locator('.ag-row button:not(.check)', { hasText: 'Dentist' }).first().click(); await settled(); await shot('event-details'); await page.keyboard.press('Escape');
  await calendarView('Month');
  const menu = async (item) => { await page.getByRole('button', { name: 'New', exact: true }).click(); await page.getByRole('menuitem', { name: item }).click(); await settled(); };
  await menu('Event'); await shot('event-new'); await page.keyboard.press('Escape'); await settled();
  await menu('Appointment'); await shot('appointment-new'); await page.keyboard.press('Escape'); await settled();
  await menu('Assignment'); await shot('assignment-new'); await page.keyboard.press('Escape'); await settled();
  await page.evaluate(() => { location.hash = '#/notes'; }); await page.locator('.note-row').first().click(); await settled(); await shot('note');
  await page.getByRole('button', { name: 'All apps' }).click(); await settled(); await shot('launcher'); await page.keyboard.press('Escape'); await settled();
  await page.locator('.searchbar').click(); await page.keyboard.type('lab'); await settled(); await shot('search'); await page.keyboard.press('Escape'); await settled();
  await page.getByRole('button', { name: /^Notifications/ }).click(); await settled(); await shot('notifications'); await page.keyboard.press('Escape');
  // Each theme once, on the calendar, in the scheme this run is for.
  if (wanted(onlyViews, 'themes')) for (const family of ['midnight', 'ocean', 'forest', 'lavender', 'rose']) {
    await page.evaluate((f) => { const p = JSON.parse(localStorage.getItem('studyhub.prefs')); p.appearance.family = f; localStorage.setItem('studyhub.prefs', JSON.stringify(p)); location.hash = '#/calendar'; }, family);
    await page.reload(); await page.locator('.cal').waitFor(); await settled(); await page.screenshot({ path: `${out}/${size}-${colorScheme}-theme-${family}.png` });
  }
  if (width >= 1000) { await page.goto(`${base}#/calendar+todo`); await page.reload(); await settled(); await shot('split'); }
  await context.close();
}

// A few at a time: quick, without starving the machine and blurring transitions.
const jobs = Object.keys(SIZES).filter((s) => wanted(onlySizes, s)).flatMap((s) => ['light', 'dark'].map((c) => [s, c]));
const failed = [];
await Promise.all(Array.from({ length: 5 }, async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) await capture(...job).catch((e) => failed.push(`${job.join(' ')}: ${e.message.split('\n')[0]}`));
}));
if (failed.length) console.error(failed.join('\n'));
await browser.close();
await server?.close();
process.exit(failed.length ? 1 : 0);
