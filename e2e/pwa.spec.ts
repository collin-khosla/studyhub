import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { expect, test } from '@playwright/test';
import { cached, go, settle } from './helpers';

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
/** Serves the real build, and can publish it again as a different version. */
let server: Server, url: string, build: string;
test.beforeEach(async () => {
  build = 'A';
  server = createServer(async (req, res) => {
    const path = new URL(req.url!, 'http://x').pathname;
    const name = path === '/' ? 'index.html' : path.slice(1);
    try {
      let body: Buffer | string = await readFile(join('dist', name));
      if (name === 'index.html') body = body.toString().replace('<head>', `<head><meta name="build" content="${build}">`);
      if (name === 'sw.js') body = body.toString().replace(/(url:"index\.html",revision:")[^"]*/, `$1${build}`);
      res.writeHead(200, { 'content-type': TYPES[extname(name)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise<void>((ready) => server.listen(0, ready));
  url = `http://localhost:${(server.address() as AddressInfo).port}/`;
});
test.afterEach(() => new Promise<void>((done) => { server.close(() => done()); server.closeAllConnections(); }));

test('an update waits to be asked, then keeps everything', async ({ page }) => {
  const version = () => page.locator('meta[name=build]').getAttribute('content');
  await page.goto(url);
  await cached(page);
  await page.getByRole('button', { name: /Enter StudyHub/ }).click();
  await expect(page.locator('.home')).toHaveCount(0);
  await go(page, 'MyNotes');
  await page.getByRole('button', { name: 'New note' }).first().click();
  await page.getByRole('textbox', { name: 'Title' }).fill('Before the update');
  await page.locator('.ProseMirror').click();
  await page.keyboard.type('First half,');

  build = 'B';
  await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())!.update(); });
  const bar = page.locator('.update-bar');
  await expect(bar).toContainText('A new version is ready');
  // Nothing moved: same version on screen, and the cursor is still in the note.
  expect(await version()).toBe('A');
  await page.keyboard.type(' second half');
  await expect(page.locator('.ProseMirror')).toHaveText('First half, second half');
  await bar.getByRole('button', { name: 'Later' }).click();
  await expect(bar).toHaveCount(0);

  await page.reload();
  expect(await version()).toBe('A');
  await expect(bar).toBeVisible();
  await page.locator('.ProseMirror').click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(', and one more thing');
  await bar.getByRole('button', { name: 'Update' }).click();
  await expect.poll(version).toBe('B');
  await expect(page.locator('.ProseMirror')).toHaveText('First half, second half, and one more thing');
  await expect(bar).toHaveCount(0);
});

test('it can be installed, and starts without a connection', async ({ page, context }) => {
  await page.goto(url);
  await cached(page);
  const manifest = await (await page.request.get(`${url}manifest.webmanifest`)).json() as { name: string; display: string; start_url: string; icons: { src: string; sizes: string; purpose?: string }[]; shortcuts: { url: string }[] };
  expect(manifest).toMatchObject({ name: 'StudyHub', display: 'standalone' });
  for (const icon of manifest.icons) {
    const size = await page.evaluate(async (src) => { const i = new Image(); i.src = src; await i.decode(); return `${i.naturalWidth}x${i.naturalHeight}`; }, icon.src);
    expect(size).toBe(icon.sizes);
  }
  expect(manifest.icons.some((i) => i.purpose === 'maskable')).toBe(true);
  const cdp = await context.newCDPSession(page);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  expect(installabilityErrors.map((e) => e.errorId).filter((e) => e !== 'in-incognito')).toEqual([]);
  await settle(page);
  await new Promise<void>((done) => { server.close(() => done()); server.closeAllConnections(); });
  await page.goto('about:blank');
  await page.goto(new URL(manifest.shortcuts[1].url, url).href);
  await page.getByRole('button', { name: /Enter StudyHub|Continue/ }).click();
  await expect(page.getByRole('region', { name: 'To-Do', exact: true })).toBeVisible();
  await new Promise<void>((ready) => { server = createServer().listen(0, ready); });
});
