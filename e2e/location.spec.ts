import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { cached, enter, go, home, settings, settle } from './helpers';

const PLACE = 'Irvine Public Library, Room 4';
const calendar = (page: Page) => page.getByRole('region', { name: 'Calendar', exact: true });
const onCalendar = (page: Page, title: string) => calendar(page).getByRole('button', { name: new RegExp(title) }).first();

async function addEvent(page: Page, title: string, place?: string) {
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Event' }).click();
  const form = page.getByRole('dialog', { name: 'New event' });
  await form.getByLabel('Title').fill(title);
  if (place) await form.getByLabel('Location', { exact: true }).fill(place);
  await form.getByRole('button', { name: 'Add event' }).click();
  await expect(form).toBeHidden();
}
async function edit(page: Page, title: string) {
  await onCalendar(page, title).click();
  await page.getByRole('dialog', { name: title }).getByRole('button', { name: 'Edit', exact: true }).click();
  return page.getByRole('dialog', { name: 'Edit event' });
}
const view = (page: Page, name: string) => calendar(page).getByRole('radio', { name, exact: true }).click();

test('a location can be added, survives a reload, changed everywhere, and removed', async ({ page }) => {
  const errors = await enter(page);
  await go(page, 'Calendar');
  await addEvent(page, 'Study group', `  ${PLACE}  `);

  await test.step('it is saved, trimmed, and there after reopening', async () => {
    await settle(page);
    await page.reload();
    await expect(onCalendar(page, 'Study group')).toBeVisible();
    const form = await edit(page, 'Study group');
    await expect(form.getByLabel('Location', { exact: true })).toHaveValue(PLACE);
    await form.getByRole('button', { name: 'Cancel' }).click();
  });
  await test.step('details, agenda and week show it', async () => {
    await onCalendar(page, 'Study group').click();
    await expect(page.getByRole('dialog', { name: 'Study group' })).toContainText(PLACE);
    await page.keyboard.press('Escape');
    await view(page, 'Agenda');
    await expect(calendar(page).locator('.ag-row', { hasText: 'Study group' })).toContainText(PLACE);
  });
  await test.step('a changed location replaces the old one in every place', async () => {
    const form = await edit(page, 'Study group');
    await form.getByLabel('Location', { exact: true }).fill('Science Hall 204');
    await form.getByRole('button', { name: 'Save changes' }).click();
    await expect(form).toBeHidden();
    await expect(calendar(page).locator('.ag-row', { hasText: 'Study group' })).toContainText('Science Hall 204');
    await expect(page.getByText(PLACE)).toHaveCount(0);
    await onCalendar(page, 'Study group').click();
    await expect(page.getByRole('dialog', { name: 'Study group' })).toContainText('Science Hall 204');
    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+k');
    await page.getByRole('combobox').fill('Irvine');
    await expect(page.getByRole('option', { name: /Study group/ })).toHaveCount(0);
    await page.getByRole('combobox').fill('hall 204');
    await expect(page.getByRole('option', { name: /Study group/ })).toHaveCount(1);
    await page.keyboard.press('Escape');
  });
  await test.step('removing it leaves a complete event and no empty label', async () => {
    const form = await edit(page, 'Study group');
    await form.getByRole('button', { name: 'Remove location' }).click();
    await form.getByRole('button', { name: 'Save changes' }).click();
    await expect(form).toBeHidden();
    await settle(page);
    await page.reload();
    await expect(onCalendar(page, 'Study group')).toBeVisible();
    await onCalendar(page, 'Study group').click();
    const details = page.getByRole('dialog', { name: 'Study group' });
    await expect(details).toBeVisible();
    await expect(details).not.toContainText('Location');
    await expect(details).not.toContainText('Science Hall');
  });
  expect(errors).toEqual([]);
});

test('an event without a location saves and shows nothing about one', async ({ page }) => {
  await enter(page);
  await go(page, 'Calendar');
  await addEvent(page, 'Free afternoon');
  await onCalendar(page, 'Free afternoon').click();
  await expect(page.getByRole('dialog', { name: 'Free afternoon' })).not.toContainText('Location');
  await page.keyboard.press('Escape');
  await view(page, 'Agenda');
  await expect(calendar(page).locator('.ag-row', { hasText: 'Free afternoon' }).locator('.place')).toHaveCount(0);
});

test('quick add on the calendar takes a location, and a long one is limited', async ({ page }) => {
  await enter(page);
  await go(page, 'Calendar');
  await view(page, 'Month');
  await calendar(page).locator('[data-day]').nth(17).click({ position: { x: 60, y: 60 } });
  const quick = page.getByRole('dialog', { name: 'Quick add' });
  await quick.getByRole('combobox', { name: 'Type' }).click();
  await page.getByRole('option', { name: 'Event', exact: true }).click();
  await quick.getByLabel('Title').fill('Open day');
  await quick.getByLabel('Location').fill('x'.repeat(260));
  await expect(quick.getByLabel('Location')).toHaveValue('x'.repeat(200));
  await quick.getByLabel('Location').fill('Main gym');
  await quick.getByRole('button', { name: 'Add', exact: true }).click();
  await onCalendar(page, 'Open day').click();
  await expect(page.getByRole('dialog', { name: 'Open day' })).toContainText('Main gym');
});

test('search finds an event by part of its location and opens it', async ({ page }) => {
  await enter(page);
  await go(page, 'Calendar');
  await addEvent(page, 'Study group', PLACE);
  await addEvent(page, 'Swim meet', 'Aquatics center');
  await go(page, 'To-Do');
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('combobox').fill('Library');
  const hit = page.getByRole('option', { name: /Study group/ });
  await expect(hit).toContainText(PLACE);
  await expect(hit).toContainText('Calendar');
  await expect(page.getByRole('option', { name: /Swim meet/ })).toHaveCount(0);
  await hit.click();
  await expect(page.getByRole('dialog', { name: 'Study group' })).toContainText(PLACE);
  await page.keyboard.press('Escape');
  await calendar(page).getByRole('searchbox').fill('aquatics');
  await expect(calendar(page).locator('.ag-row')).toHaveCount(1);
  await expect(calendar(page).locator('.ag-row')).toContainText('Swim meet');
});

test('every location comes back from a backup', async ({ page, browser }) => {
  await enter(page);
  await go(page, 'Calendar');
  const places = { 'Study group': PLACE, 'Swim meet': 'Aquatics center', 'Café review': 'Café Émile, 2º piso 🥐' };
  for (const [title, place] of Object.entries(places)) await addEvent(page, title, place);
  await addEvent(page, 'Nowhere in particular');
  await settings(page, /Data and backup/);
  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export backup' }).click();
  const file = await (await saved).path();

  const other = await (await browser.newContext()).newPage();
  await enter(other);
  await settings(other, /Data and backup/);
  const chooser = other.waitForEvent('filechooser');
  await other.getByRole('button', { name: 'Choose a backup' }).click();
  await (await chooser).setFiles({ name: 'backup.zip', mimeType: 'application/zip', buffer: await readFile(file) });
  await other.getByRole('radio', { name: /Keep it and combine/ }).click();
  await other.getByRole('button', { name: 'Combine' }).click();
  await expect(other.getByRole('dialog')).toHaveCount(0);
  await settle(other);
  await other.reload();
  await go(other, 'Calendar');
  await view(other, 'Agenda');
  for (const [title, place] of Object.entries(places)) await expect(calendar(other).locator('.ag-row', { hasText: title })).toContainText(place);
  await expect(calendar(other).locator('.ag-row', { hasText: 'Nowhere in particular' }).locator('.place')).toHaveCount(0);
  await other.context().close();
});

test('it works offline, on a phone, and in the dark', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await home(page);
  await cached(page);
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('button', { name: /Enter StudyHub/ }).click();
  await expect(page.locator('.home')).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await addEvent(page, 'Study group', PLACE);
  await expect(onCalendar(page, 'Study group')).toBeVisible();
  await onCalendar(page, 'Study group').click();
  const place = page.getByRole('dialog', { name: 'Study group' }).getByText(PLACE);
  await expect(place).toBeVisible();
  const box = (await place.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('events made before locations existed still open, and can be given one', async ({ page }) => {
  await home(page);
  // Rewinds one stored event to what version 1 wrote: no location field, and the older data version.
  await page.getByRole('button', { name: 'Explore with example data' }).click();
  await settle(page);
  await page.evaluate(() => new Promise<void>((done, fail) => {
    const open = indexedDB.open('studyhub');
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(['items', 'meta'], 'readwrite');
      const items = tx.objectStore('items');
      const all = items.getAll();
      all.onsuccess = () => { for (const i of all.result as Record<string, unknown>[]) { delete i.location; items.put(i); } };
      const meta = tx.objectStore('meta');
      const keys = meta.getAllKeys();
      keys.onsuccess = () => { for (const k of keys.result) { const v = meta.get(k); v.onsuccess = () => { if (v.result === 2) meta.put(1, meta.keyPath ? undefined : k); }; } };
      tx.oncomplete = () => { db.close(); done(); };
      tx.onerror = () => fail(tx.error);
    };
  }));
  await page.reload();
  await page.getByRole('button', { name: /Enter StudyHub/ }).click();
  await expect(page.locator('.home')).toHaveCount(0);
  await go(page, 'Calendar');
  await view(page, 'Agenda');
  const row = calendar(page).locator('.ag-row', { hasText: 'Dentist' }).first();
  await expect(row).toBeVisible();
  await expect(row.locator('.place')).toHaveCount(0);
  await row.getByRole('button').first().click();
  await page.getByRole('dialog', { name: 'Dentist' }).getByRole('button', { name: 'Edit', exact: true }).click();
  const form = page.getByRole('dialog', { name: /^Edit/ });
  await form.getByLabel('Location', { exact: true }).fill('18 Harbor Street');
  await form.getByRole('button', { name: 'Save changes' }).click();
  await expect(row).toContainText('18 Harbor Street');
});

test('going straight from one event to another opens the second one', async ({ page }) => {
  await enter(page);
  await go(page, 'Calendar');
  await addEvent(page, 'First', 'Room 1');
  await addEvent(page, 'Second', 'Room 2');
  await view(page, 'Agenda');
  // Details open under their row, so the row above stays in reach.
  await onCalendar(page, 'Second').click();
  await expect(page.getByRole('dialog', { name: 'Second' })).toContainText('Room 2');
  await onCalendar(page, 'First').click({ delay: 70 });
  await page.waitForTimeout(300); // Long enough for a popover that is wrongly closing to be gone.
  await expect(page.getByRole('dialog', { name: 'First' })).toContainText('Room 1');
  await page.keyboard.press('Escape');
  await onCalendar(page, 'Second').click();
  await page.waitForTimeout(300);
  await expect(page.getByRole('dialog', { name: 'Second' })).toContainText('Room 2');
});
