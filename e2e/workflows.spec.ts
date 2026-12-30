import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { cached, choose, enter, go, home, PDF, settings, settle, withSample } from './helpers';

test('A: an assignment made in Calendar shows in To-Do, and finishing it there finishes it in Calendar', async ({ page }) => {
  const errors = await enter(page);
  await go(page, 'Calendar');
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Assignment' }).click();
  const form = page.getByRole('dialog', { name: 'New assignment' });
  await form.getByLabel('Title').fill('Persuasive essay');
  await choose(page, form.getByRole('combobox', { name: 'Subject' }), 'English');
  await form.getByRole('button', { name: /^Assigned:/ }).click();
  await page.getByRole('button', { name: 'Today', exact: true }).last().click();
  await form.getByRole('button', { name: /^Due:/ }).click();
  await page.getByRole('button', { name: 'Tomorrow', exact: true }).last().click();
  await form.getByRole('radio', { name: /Large/ }).click();
  await form.getByRole('button', { name: 'Add assignment' }).click();
  await expect(form).toBeHidden();
  const onCalendar = page.getByRole('region', { name: 'Calendar', exact: true }).getByRole('button', { name: /Persuasive essay/ }).first();
  await expect(onCalendar).toBeVisible();

  await go(page, 'To-Do');
  const todo = page.getByRole('region', { name: 'To-Do', exact: true });
  const row = todo.locator('.task', { hasText: 'Persuasive essay' });
  await expect(row).toContainText('Due tomorrow');
  await expect(row).toContainText('English');
  await expect(row).toContainText('High');
  await row.getByRole('checkbox', { name: 'Complete Persuasive essay' }).click();
  await expect(todo.getByRole('checkbox', { name: 'Complete Persuasive essay' })).toHaveCount(0);

  await go(page, 'Calendar');
  await expect(page.locator('.ev.done', { hasText: 'Persuasive essay' }).first()).toBeVisible();
  await settle(page);
  await page.reload();
  await expect(page.locator('.ev.done', { hasText: 'Persuasive essay' }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('B: a PDF can be filed under Science, found by search, previewed and downloaded intact', async ({ page }) => {
  const errors = await enter(page);
  await go(page, 'Course Archive');
  const archive = page.getByRole('region', { name: 'Course Archive', exact: true });
  await archive.locator('.folders').getByRole('button', { name: /Science/ }).first().click();
  await expect(archive.getByRole('heading', { level: 1, name: 'Science' })).toBeVisible();
  const chooser = page.waitForEvent('filechooser');
  await archive.getByRole('button', { name: 'Upload', exact: true }).click();
  await (await chooser).setFiles({ name: 'Photosynthesis notes.pdf', mimeType: 'application/pdf', buffer: PDF });
  await expect(archive.getByRole('button', { name: /Photosynthesis notes/ }).first()).toBeVisible();
  await settle(page);
  await page.reload();

  await expect(archive).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('combobox', { name: 'Search everything' }).fill('photosyn');
  await page.getByRole('option', { name: /Photosynthesis notes/ }).click();
  const preview = page.getByRole('dialog');
  // Playwright's own Chromium and Firefox have no PDF viewer, so there the file is offered in a new tab instead.
  if (await page.evaluate(() => navigator.pdfViewerEnabled)) await expect(preview.locator('iframe.pdf-view')).toHaveAttribute('src', /^blob:/);
  else await expect(preview.getByRole('link', { name: 'Open the PDF in a new tab' })).toHaveAttribute('href', /^blob:/);
  await expect(preview.getByRole('combobox', { name: 'Subject' })).toContainText('Science');
  const saving = page.waitForEvent('download');
  await preview.getByRole('button', { name: 'Download' }).click();
  const file = await saving;
  expect(file.suggestedFilename()).toBe('Photosynthesis notes.pdf');
  expect((await readFile(await file.path())).equals(PDF)).toBe(true);
  expect(errors).toEqual([]);
});

test('C: a Mathematics note keeps its headings, lists and formatting', async ({ page }) => {
  const errors = await enter(page);
  await go(page, 'MyNotes');
  await page.getByRole('button', { name: 'New note' }).first().click();
  await page.getByLabel('Note title').fill('Quadratics');
  await choose(page, page.locator('.note-props').getByRole('combobox', { name: 'Subject' }), 'Mathematics');
  const body = page.locator('.ProseMirror');
  await body.click();
  await page.keyboard.type('# Vertex form');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Complete the ');
  await page.getByRole('button', { name: 'Bold' }).click();
  await page.keyboard.type('square');
  await page.getByRole('button', { name: 'Bold' }).click();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Bulleted list' }).click();
  await page.keyboard.type('Find a');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Find h and k');
  await expect(page.locator('.save-state')).toHaveText('Saved');
  await settle(page);
  await page.reload();
  await expect(page.getByLabel('Note title')).toHaveValue('Quadratics');
  await expect(body.locator('h1')).toHaveText('Vertex form');
  await expect(body.locator('strong')).toHaveText('square');
  await expect(body.locator('ul li')).toHaveText(['Find a', 'Find h and k']);
  await expect(page.locator('.note-props').getByRole('combobox', { name: 'Subject' })).toContainText('Mathematics');
  expect(errors).toEqual([]);
});

test('C2: text typed just before a sudden close is recovered', async ({ page }) => {
  await enter(page);
  await go(page, 'MyNotes');
  await page.getByRole('button', { name: 'New note' }).first().click();
  await page.getByLabel('Note title').fill('Half a thought');
  await page.locator('.ProseMirror').click();
  await page.keyboard.type('Do not lose this');
  await page.reload();
  await expect(page.getByLabel('Note title')).toHaveValue('Half a thought');
  await expect(page.locator('.ProseMirror')).toContainText('Do not lose this');
});

test('D: theme, accent, app order and widgets survive a refresh', async ({ page }) => {
  const errors = await withSample(page);
  await settings(page, /^Appearance/);
  await page.getByRole('radio', { name: 'Dark' }).click();
  const before = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent-raw').trim());
  await page.getByRole('radiogroup', { name: 'Accent color' }).getByRole('radio').nth(3).click();
  await settings(page, /^Workspace/);
  await page.getByRole('button', { name: 'Move To-Do up' }).click();
  await settings(page, /^Home screen/);
  await page.getByRole('switch', { name: 'Show Focus timer' }).click();
  await page.getByRole('button', { name: 'Move Next two weeks up' }).click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent-raw').trim())).not.toBe(before);
  const dock = page.getByRole('navigation', { name: 'Apps' }).locator('.dock-btn');
  await expect(dock.nth(0)).toHaveAccessibleName('To-Do');
  await expect(dock.nth(1)).toHaveAccessibleName('Calendar');
  await page.getByRole('button', { name: 'StudyHub home' }).click();
  await expect(page.locator('.widget').nth(1)).toHaveAccessibleName('Next two weeks');
  await expect(page.getByRole('region', { name: 'Focus timer' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('E: a backup restores everything into an empty browser, files included', async ({ page, browser }) => {
  await enter(page);
  await page.keyboard.press('q');
  await page.getByRole('dialog').getByLabel('Add a task').fill('Read chapter 4 tomorrow #history');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await go(page, 'Course Archive');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  await (await chooser).setFiles({ name: 'syllabus.pdf', mimeType: 'application/pdf', buffer: PDF });
  await expect(page.getByRole('button', { name: /syllabus/ }).first()).toBeVisible();
  await settings(page, /^Data and backup/);
  const saving = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export backup' }).click();
  const zip = await (await saving).path();

  const clean = await browser.newContext();
  const other = await clean.newPage();
  await enter(other);
  await settings(other, /^Data and backup/);
  const pick = other.waitForEvent('filechooser');
  await other.getByRole('button', { name: 'Choose a backup' }).click();
  await (await pick).setFiles({ name: 'backup.zip', mimeType: 'application/zip', buffer: await readFile(zip) });
  const dialog = other.getByRole('dialog');
  await expect(dialog).toContainText('1 assignment, task or event');
  await expect(dialog).toContainText('1 file or link');
  await dialog.getByRole('radio', { name: 'Replace it' }).click();
  await dialog.getByRole('button', { name: 'Replace everything' }).click();
  await expect(dialog).toBeHidden();
  await other.reload();
  await go(other, 'To-Do');
  await expect(other.locator('.task', { hasText: 'Read chapter 4' })).toContainText('History');
  await go(other, 'Course Archive');
  await other.getByRole('button', { name: /syllabus/ }).first().click();
  const back = other.waitForEvent('download');
  await other.getByRole('dialog').getByRole('button', { name: 'Download' }).click();
  expect((await readFile(await (await back).path())).equals(PDF)).toBe(true);
  await clean.close();
});

test('E2: a file that is not a backup is refused and changes nothing', async ({ page }) => {
  await withSample(page);
  await settings(page, /^Data and backup/);
  const pick = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose a backup' }).click();
  await (await pick).setFiles({ name: 'holiday.zip', mimeType: 'application/zip', buffer: Buffer.from('not a zip') });
  await expect(page.locator('.toast')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await go(page, 'To-Do');
  await expect(page.locator('.task').first()).toBeVisible();
});

test('F: after one visit, everything opens and saves without a connection', async ({ page, context }) => {
  await home(page);
  await cached(page);
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('button', { name: /Enter StudyHub/ }).click();
  for (const app of ['Calendar', 'Course Archive', 'MyNotes', 'Focus', 'Settings', 'To-Do']) await go(page, app);
  await page.getByLabel('Add a task').fill('Offline task due tomorrow');
  await page.keyboard.press('Enter');
  await expect(page.locator('.task', { hasText: 'Offline task' })).toBeVisible();
  await go(page, 'Course Archive');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  await (await chooser).setFiles({ name: 'offline.pdf', mimeType: 'application/pdf', buffer: PDF });
  await expect(page.getByRole('button', { name: /offline/ }).first()).toBeVisible();
  await settle(page);
  await page.reload();
  await expect(page.getByRole('button', { name: /offline/ }).first()).toBeVisible();
  await settings(page, /^About/);
  await expect(page.getByText('Ready. Every app, note and stored file works without a connection.')).toBeVisible();
});
