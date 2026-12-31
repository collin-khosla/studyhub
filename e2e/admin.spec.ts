import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { choose, enter, go, home, openConsole, panel, PASSWORD, settings, settle, withSample } from './helpers';

const nav = (page: Page) => page.getByRole('navigation', { name: 'Console' });
const stored = (page: Page) => page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
const download = async (page: Page, name: string) => { const saved = page.waitForEvent('download'); await page.getByRole('button', { name, exact: true }).click(); return saved; };

test('the console opens with the right password only, and closes on logout', async ({ page, context }) => {
  await enter(page);
  await openConsole(page, 'not the password');
  await expect(page.getByText('That isn’t the administrator password.')).toBeVisible();
  await expect(page.getByLabel('Administrator password')).toHaveValue('');
  await expect(nav(page)).toHaveCount(0);

  await page.getByLabel('Administrator password').fill(PASSWORD);
  await page.keyboard.press('Enter');
  await expect(nav(page)).toBeVisible();
  await expect(page.getByText('This browser only')).toBeVisible();

  await test.step('nothing that could be used to sign in is within reach of a script', async () => {
    expect(await stored(page)).not.toContain(PASSWORD);
    expect(await page.evaluate(() => document.cookie)).not.toContain('admin');
    const [cookie] = (await context.cookies()).filter((c) => c.name.includes('admin'));
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Strict', path: '/' });
    expect(await stored(page)).not.toContain(cookie.value);
    const names = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
    expect(names).toEqual(['studyhub']);
  });
  await test.step('it is still open after a reload', async () => {
    await page.reload();
    await expect(nav(page)).toBeVisible();
  });
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByLabel('Administrator password')).toBeVisible();
  expect((await context.cookies()).filter((c) => c.name.includes('admin'))).toEqual([]);
  expect(await page.evaluate(() => fetch('/api/admin?action=status').then((r) => r.status))).toBe(401);
  await page.reload();
  await expect(page.getByLabel('Administrator password')).toBeVisible();
});

test('it locks itself when it isn’t used, and in every tab at once', async ({ page, context }) => {
  await page.clock.install();
  await enter(page);
  await openConsole(page);
  await expect(nav(page)).toBeVisible();
  const other = await context.newPage();
  await other.goto('/#/settings');
  await other.getByRole('button', { name: /Continue to Settings/ }).click();
  await settings(other, /^Creator & Admin Console/);
  await expect(nav(other)).toBeVisible();
  await other.getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByLabel('Administrator password')).toBeVisible();
  await other.close();

  await page.getByLabel('Administrator password').fill(PASSWORD);
  await page.keyboard.press('Enter');
  await expect(nav(page)).toBeVisible();
  await page.clock.runFor('14:00');
  await expect(nav(page)).toBeVisible();
  await page.clock.runFor('01:30');
  await expect(page.getByText('locked itself after 15 minutes')).toBeVisible();
});

test('without a password on the server, or without a server, it stays closed and says why', async ({ page }) => {
  await enter(page);
  const answer = (status: number, body: unknown, contentType = 'application/json') => page.route('**/api/admin*', (r) => r.fulfill({ status, contentType, body: typeof body === 'string' ? body : JSON.stringify(body) }));
  await answer(503, { error: 'unconfigured', problem: 'missing' });
  await settings(page, /^Creator & Admin Console/);
  await expect(page.getByText('Sign-in isn’t set up yet')).toBeVisible();
  await expect(page.getByText('STUDYHUB_ADMIN_SESSION_SECRET')).toBeVisible();
  await expect(page.getByLabel('Administrator password')).toHaveCount(0);
  await page.unrouteAll();
  await answer(200, '<!doctype html><title>StudyHub</title>', 'text/html');
  await page.getByRole('button', { name: 'Check again' }).click();
  await expect(page.getByText('The sign-in service didn’t answer')).toBeVisible();
  await expect(nav(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Data and backup' }).last().click();
  await expect(page.getByRole('button', { name: 'Export backup' })).toBeVisible();
});

test('every screen shows what is really there', async ({ page }) => {
  const errors = await withSample(page);
  await openConsole(page);
  const tile = (name: string) => page.locator('.tiles li', { hasText: name }).locator('b');
  await panel(page, 'Overview');
  await expect(tile('Appointments')).toHaveText('1');
  await expect(page.locator('.admin-facts')).toHaveCount(2);
  await page.keyboard.press('p');
  const form = page.getByRole('dialog', { name: 'New appointment' });
  await form.getByLabel('Title').fill('Counted');
  await form.getByRole('button', { name: 'Add appointment' }).click();
  await expect(tile('Appointments')).toHaveText('2');

  await panel(page, 'Data');
  await page.getByRole('button', { name: 'Run the check' }).click();
  await expect(page.getByRole('list', { name: 'Results' }).locator('.finding.ok')).toHaveCount(7);
  await page.getByRole('button', { name: 'Rebuild' }).click();
  await expect(page.getByText('Search is working')).toBeVisible();

  await panel(page, 'Appearance and themes');
  await page.getByRole('button', { name: 'Check every theme' }).click();
  await expect(page.getByText(/^All 22 variants pass/)).toBeVisible();

  for (const name of ['Diagnostics', 'Creator tools', 'Defaults and categories']) await panel(page, name);
  await panel(page, 'Activity');
  for (const words of ['Console unlocked', 'Integrity check run', 'Search index rebuilt']) await expect(page.locator('.activity')).toContainText(words);
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Clear' }).click();
  await expect(page.locator('.activity li')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('damage is found, and repairing it keeps every record', async ({ page }) => {
  await withSample(page);
  await settle(page);
  await page.evaluate(() => new Promise<void>((done, fail) => {
    const open = indexedDB.open('studyhub');
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction(['items', 'blobs'], 'readwrite'), items = tx.objectStore('items'), all = items.getAll();
      all.onsuccess = () => { items.put({ ...all.result[0], subjectId: 'no-such-subject' }); };
      tx.oncomplete = () => { db.close(); done(); };
      tx.onerror = () => fail(tx.error);
    };
  }));
  await openConsole(page);
  await panel(page, 'Data');
  const total = await page.locator('.admin-facts > div', { hasText: 'Tasks' }).locator('dd').textContent();
  await page.getByRole('button', { name: 'Run the check' }).click();
  await expect(page.locator('.finding.warn')).toContainText('1 record points to something that no longer exists');
  await page.getByRole('button', { name: 'Repair', exact: true }).click();
  await expect(page.getByText('Repaired 1 record')).toBeVisible();
  await expect(page.locator('.finding.warn')).toHaveCount(0);
  await expect(page.locator('.admin-facts > div', { hasText: 'Tasks' }).locator('dd')).toHaveText(total!);
});

test('a reset needs the phrase, a valid session and a backup first', async ({ page }) => {
  await withSample(page);
  await openConsole(page);
  await panel(page, 'Data');
  const ask = page.getByRole('dialog', { name: 'Reset StudyHub in this browser?' });
  const press = page.getByRole('button', { name: 'Reset everything' });
  await press.click();
  const go2 = ask.getByRole('button', { name: 'Reset everything' });
  await expect(go2).toBeDisabled();
  await ask.getByLabel(/to confirm/).fill('reset');
  await expect(go2).toBeDisabled();
  await ask.getByRole('button', { name: 'Cancel' }).click();
  await expect(ask).toBeHidden();

  await test.step('an ended session changes nothing', async () => {
    await page.route('**/api/admin?action=renew', (r) => r.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"signed-out","signedIn":false}' }));
    await press.click();
    await ask.getByLabel(/to confirm/).fill('reset studyhub');
    await go2.click();
    await expect(page.getByText('nothing was changed')).toBeVisible();
    await expect(page.getByLabel('Administrator password')).toBeVisible();
    await page.unrouteAll();
    await page.reload();
    await go(page, 'Calendar');
    await page.getByRole('radio', { name: 'Agenda', exact: true }).click();
    await expect(page.locator('.ag-row', { hasText: 'Dentist' }).first()).toBeVisible();
  });
  await openAgain(page);
  await panel(page, 'Data');
  await press.click();
  await ask.getByLabel(/to confirm/).fill('Reset StudyHub');
  const saved = page.waitForEvent('download');
  await go2.click();
  const file = await saved;
  expect(file.suggestedFilename()).toMatch(/before-reset.*\.zip$/);
  expect((await readFile(await file.path())).length).toBeGreaterThan(1000);
  await expect(page.getByRole('button', { name: 'Explore with example data' })).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('studyhub.')).includes('studyhub.adminLog'))).toBe(true);
});
const openAgain = async (page: Page) => {
  await settings(page, /^Creator & Admin Console/);
  // The page may still hold the session that was only refused above.
  if (!(await nav(page).or(page.getByLabel('Administrator password')).first().isVisible())) await expect(nav(page).or(page.getByLabel('Administrator password'))).toBeVisible();
  if (await page.getByLabel('Administrator password').isVisible()) { await page.getByLabel('Administrator password').fill(PASSWORD); await page.keyboard.press('Enter'); }
  await expect(nav(page)).toBeVisible();
};

test('the diagnostic report holds no one’s work', async ({ page }) => {
  await enter(page);
  await page.keyboard.press('p');
  const form = page.getByRole('dialog', { name: 'New appointment' });
  await form.getByLabel('Title').fill('Zebra crossing');
  await form.getByLabel('Location', { exact: true }).fill('Hidden Lane 9');
  await form.getByLabel('Description').fill('Quagga instructions');
  await form.getByRole('button', { name: 'Add appointment' }).click();
  await expect(form).toBeHidden();
  await openConsole(page);
  await panel(page, 'Diagnostics');
  await page.getByRole('button', { name: 'Run the check' }).click();
  await page.getByRole('button', { name: 'Prepare a report' }).click();
  const text = await readFile(await (await download(page, 'Download')).path(), 'utf8');
  expect(await page.getByLabel('Report contents').textContent()).toBe(text);
  for (const secret of ['Zebra', 'Hidden Lane', 'Quagga', PASSWORD, process.env.STUDYHUB_ADMIN_SESSION_SECRET!]) expect(text).not.toContain(secret);
  expect(JSON.parse(text)).toMatchObject({ report: 'StudyHub diagnostics', counts: { appointments: 1 }, storage: { kind: 'indexeddb' }, integrity: { findings: expect.any(Array) } });
});

test('a backup can be checked without importing it, and a bad file is refused', async ({ page }) => {
  await withSample(page);
  await openConsole(page);
  await panel(page, 'Data');
  const buffer = await readFile(await (await download(page, 'Export backup')).path());
  const pick = async (data: Buffer) => { const chooser = page.waitForEvent('filechooser'); await page.getByRole('button', { name: 'Choose a file' }).click(); await (await chooser).setFiles({ name: 'b.zip', mimeType: 'application/zip', buffer: data }); };
  await pick(buffer);
  const report = page.getByRole('dialog', { name: 'Backup check' });
  await expect(report).toContainText('This backup is complete');
  await expect(report).toContainText('3, current');
  await report.getByRole('button', { name: 'Done' }).click();
  await expect(report).toBeHidden();
  await pick(Buffer.from('not a zip'));
  await expect(report).toBeHidden();
  await expect(page.locator('.toast').last()).toContainText(/backup/i);
});

test('defaults change what a new start looks like, not what is in use', async ({ page, browser }) => {
  await enter(page);
  await go(page, 'Calendar');
  await page.getByRole('radio', { name: 'Week', exact: true }).click();
  await openConsole(page);
  await panel(page, 'Defaults and categories');
  await page.getByRole('button', { name: /^Make default Ocean/ }).click();
  await choose(page, page.getByRole('combobox', { name: 'Default for Calendar view' }), 'Agenda');
  await expect(page.getByText('Yours is set to Month.')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-family', 'paper');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-family', 'paper');
  const file = await download(page, 'Download site-defaults.json');
  expect(file.suggestedFilename()).toBe('site-defaults.json');
  expect(JSON.parse(await readFile(await file.path(), 'utf8'))).toMatchObject({ 'appearance.family': 'ocean', 'calendar.view': 'agenda' });
  await page.getByRole('button', { name: 'Use the defaults myself' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Use the defaults' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-family', 'ocean');
  await page.getByRole('button', { name: 'Undo' }).last().click();
  await expect(page.locator('html')).toHaveAttribute('data-family', 'paper');
  const visitor = await (await browser.newContext()).newPage();
  await home(visitor);
  await expect(visitor.locator('html')).toHaveAttribute('data-family', 'paper');
});

test('the test environment is a separate StudyHub', async ({ page, context }) => {
  await enter(page);
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Task' }).click();
  await page.getByRole('dialog', { name: 'New task' }).getByLabel('Title').fill('My real work');
  await page.getByRole('button', { name: 'Add task' }).click();
  await openConsole(page);
  await panel(page, 'Creator tools');
  await expect(page.getByRole('button', { name: 'Add demo data' })).toHaveCount(0);
  const popup = context.waitForEvent('page');
  await page.getByRole('button', { name: 'Open the test environment' }).click();
  const box = await popup;
  await box.getByRole('button', { name: /Continue to Settings/ }).click();
  await expect(box.getByRole('region', { name: 'Test environment' })).toBeVisible();
  await go(box, 'To-Do');
  await expect(box.locator('.task')).toHaveCount(0);
  await settings(box, /^Creator & Admin Console/);
  await panel(box, 'Creator tools');
  await box.getByRole('button', { name: 'Add demo data' }).click();
  await expect(box.getByText('Added 720 made-up records')).toBeVisible();
  await settle(box);
  await page.reload();
  await go(page, 'To-Do');
  await expect(page.locator('.task')).toHaveCount(1);
  await expect(page.locator('.task')).toContainText('My real work');
  expect((await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name))).sort()).toEqual(['studyhub', 'studyhub-sandbox']);
});

test('experiments are off until turned on, and Exam Line can’t be', async ({ page }) => {
  await withSample(page);
  await go(page, 'Calendar');
  await expect(page.locator('.day[data-busy]')).toHaveCount(0);
  await openConsole(page);
  await panel(page, 'Creator tools');
  await expect(page.locator('.set-row', { hasText: 'Exam Line' })).toContainText('Not available');
  await expect(page.locator('.set-row', { hasText: 'Exam Line' }).getByRole('switch')).toHaveCount(0);
  await page.getByRole('switch', { name: 'Busy-day shading' }).click();
  await page.getByRole('switch', { name: 'Cross-fade between apps' }).click();
  await go(page, 'Calendar');
  await expect(page.locator('.day[data-busy]').first()).toBeVisible();
  // Switching faster than the fade must neither lose a click nor count as an error.
  for (const app of ['To-Do', 'MyNotes', 'Focus', 'Calendar']) await page.getByRole('navigation', { name: 'Apps' }).getByRole('button', { name: app, exact: true }).click();
  await expect(page.getByRole('region', { name: 'Calendar', exact: true })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('studyhub.errors'))).toBeNull();
});

test('the welcome can be shown again without losing anything', async ({ page }) => {
  await withSample(page);
  await openConsole(page);
  await panel(page, 'Creator tools');
  await page.getByRole('button', { name: 'Show it' }).click();
  await expect(page.locator('.home')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: /Enter StudyHub/ }).click();
  await go(page, 'Calendar');
  await page.getByRole('radio', { name: 'Agenda', exact: true }).click();
  await expect(page.locator('.ag-row', { hasText: 'Dentist' }).first()).toBeVisible();
});
