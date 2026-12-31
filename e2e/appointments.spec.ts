import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { cached, choose, enter, go, home, rewind, settings, settle, withSample } from './helpers';

const calendar = (page: Page) => page.getByRole('region', { name: 'Calendar', exact: true });
const view = (page: Page, name: string) => calendar(page).getByRole('radio', { name, exact: true }).click();
const onCalendar = (page: Page, title: string) => calendar(page).getByRole('button', { name: new RegExp(title) });
const details = (page: Page, title: string) => page.getByRole('dialog', { name: title, exact: true });
const rows = (page: Page, title: string) => calendar(page).locator('.ag-row', { hasText: title });

/** A Tuesday morning, so that times and weeks come out the same whenever this runs. */
const start = async (page: Page, open = enter) => { await page.clock.install({ time: new Date(2027, 2, 9, 9, 5) }); const errors = await open(page); await go(page, 'Calendar'); return errors; };
async function add(page: Page, title: string, { from, length, place }: { from: string; length?: string; place?: string }) {
  await page.keyboard.press('p');
  const form = page.getByRole('dialog', { name: 'New appointment' });
  await form.getByLabel('Title').fill(title);
  await form.getByLabel('From').fill(from);
  if (length) await choose(page, form.getByLabel('Length'), length);
  if (place) await form.getByLabel('Location', { exact: true }).fill(place);
  await form.getByRole('button', { name: 'Add appointment' }).click();
  await expect(form).toBeHidden();
}

test('an appointment, from making it to deleting it, in every view', async ({ page }) => {
  const errors = await start(page);
  await test.step('it is made with a time, a length, a place, a reminder and a description', async () => {
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Appointment' }).click();
    const form = page.getByRole('dialog', { name: 'New appointment' });
    await expect(form.getByLabel('Type')).toContainText('Appointment');
    await expect(form.getByLabel('Length')).toContainText('30 min');
    await form.getByLabel('Title').fill('Orthodontist');
    await form.getByLabel('From').fill('2:15 PM');
    await choose(page, form.getByLabel('Length'), '45 min');
    await expect(form.getByLabel('Until')).toHaveValue('3 PM');
    // Moving the start keeps the length.
    await form.getByLabel('From').fill('2:30 PM');
    await page.keyboard.press('Tab');
    await expect(form.getByLabel('Until')).toHaveValue('3:15 PM');
    await choose(page, form.getByLabel('Reminder'), '1 hour before');
    await form.getByLabel('Location', { exact: true }).fill('Elm Street 12');
    await form.getByLabel('Description').fill('Bring the retainer');
    await form.getByRole('button', { name: 'Add appointment' }).click();
    await expect(form).toBeHidden();
  });
  await test.step('it is there after a reload, in Month, Week, Day and Agenda', async () => {
    await settle(page);
    await page.reload();
    for (const v of ['Month', 'Week', 'Day']) {
      await view(page, v);
      const entry = onCalendar(page, 'Orthodontist');
      await expect(entry).toHaveCount(1);
      await expect(entry).toHaveAccessibleName(/Appointment.*2:30 PM to 3:15 PM.*at Elm Street 12/);
    }
    await view(page, 'Agenda');
    for (const words of ['Appointment', '2:30 PM to 3:15 PM', 'Elm Street 12']) await expect(rows(page, 'Orthodontist')).toContainText(words);
    await onCalendar(page, 'Orthodontist').click();
    for (const words of ['Appointment', '2:30 PM', 'Elm Street 12', 'Reminder 1 hour before', 'Bring the retainer']) await expect(details(page, 'Orthodontist')).toContainText(words);
    await page.keyboard.press('Escape');
  });
  await test.step('it is not a task', async () => {
    await go(page, 'To-Do');
    await expect(page.locator('.task', { hasText: 'Orthodontist' })).toHaveCount(0);
    await go(page, 'Calendar');
  });
  await test.step('it can be edited, moved and copied', async () => {
    await onCalendar(page, 'Orthodontist').click();
    await details(page, 'Orthodontist').getByRole('button', { name: 'Edit', exact: true }).click();
    const form = page.getByRole('dialog', { name: 'Edit appointment' });
    await form.getByLabel('Title').fill('Braces check');
    await form.getByRole('button', { name: 'Save changes' }).click();
    await expect(form).toBeHidden();
    await onCalendar(page, 'Braces check').click();
    await details(page, 'Braces check').getByRole('button', { name: 'Reschedule' }).click();
    const move = page.getByRole('dialog', { name: 'Reschedule' });
    await move.getByRole('button', { name: 'A day later' }).click();
    await move.getByLabel('New time').fill('4:00 PM');
    await move.getByRole('button', { name: 'Move' }).click();
    await expect(move).toBeHidden();
    await expect(rows(page, 'Braces check')).toContainText('4 PM to 4:45 PM');
    await onCalendar(page, 'Braces check').click();
    await expect(details(page, 'Braces check')).toContainText('Wed, Mar 10');
    await details(page, 'Braces check').getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menuitem', { name: 'Duplicate' }).click();
    await page.getByRole('button', { name: 'Edit the copy' }).click();
    await form.getByLabel('Title').fill('Second visit');
    await form.getByRole('button', { name: 'Save changes' }).click();
    await expect(form).toBeHidden();
    await expect(rows(page, 'Second visit')).toContainText('Elm Street 12');
    await expect(rows(page, 'Braces check')).toHaveCount(1);
  });
  await test.step('deleting can be undone', async () => {
    const remove = async () => { await onCalendar(page, 'Second visit').click(); await details(page, 'Second visit').getByRole('button', { name: 'More actions' }).click(); await page.getByRole('menuitem', { name: 'Delete' }).click(); await expect(rows(page, 'Second visit')).toHaveCount(0); };
    await remove();
    await page.locator('.toast', { hasText: 'Deleted' }).getByRole('button', { name: 'Undo' }).click();
    await expect(rows(page, 'Second visit')).toHaveCount(1);
    await remove();
    await settle(page);
    await page.reload();
    await expect(rows(page, 'Braces check')).toHaveCount(1);
    await expect(rows(page, 'Second visit')).toHaveCount(0);
  });
  expect(errors).toEqual([]);
});

test('appointments can be found, and shown alone', async ({ page }) => {
  await start(page, withSample);
  await add(page, 'Orthodontist', { from: '2:30 PM', place: 'Elm Street 12' });
  await calendar(page).getByRole('searchbox').fill('elm street');
  await expect(calendar(page).locator('.ag-row')).toHaveCount(1);
  await expect(calendar(page).locator('.ag-row')).toContainText('Orthodontist');
  await calendar(page).getByRole('searchbox').fill('');
  await view(page, 'Agenda');
  const all = await calendar(page).locator('.ag-row').count();
  const filters = page.getByRole('complementary', { name: 'Calendar filters' });
  await filters.getByRole('button', { name: 'Only show Appointment' }).click();
  await expect.poll(() => calendar(page).locator('.ag-row').count()).toBeLessThan(all);
  for (const row of await calendar(page).locator('.ag-row').allInnerTexts()) expect(row).toContain('Appointment');
  await calendar(page).locator('.cal-hidden').getByRole('button', { name: 'Show all' }).click();
  await expect(calendar(page).locator('.ag-row')).toHaveCount(all);
  await filters.getByRole('switch', { name: 'Appointment' }).click();
  await expect(rows(page, 'Orthodontist')).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('combobox').fill('orthodontist');
  await page.getByRole('option', { name: /Orthodontist/ }).first().click();
  await expect(details(page, 'Orthodontist')).toBeVisible();
});

test('overlapping entries sit side by side, and say so', async ({ page }) => {
  await start(page);
  await add(page, 'Dentist', { from: '10:00 AM', length: '1 hr' });
  await page.keyboard.press('p');
  const form = page.getByRole('dialog', { name: 'New appointment' });
  await form.getByLabel('Title').fill('Haircut');
  await form.getByLabel('From').fill('10:30 AM');
  await page.keyboard.press('Tab');
  await expect(form.getByRole('status').filter({ hasText: 'Overlaps' })).toContainText('Overlaps with “Dentist” at 10 AM');
  await form.getByRole('button', { name: 'Add appointment' }).click();
  await expect(form).toBeHidden();
  await view(page, 'Day');
  const [a, b] = await Promise.all(['Dentist', 'Haircut'].map(async (t) => (await onCalendar(page, t).boundingBox())!));
  expect(a.x + a.width).toBeLessThanOrEqual(b.x + 2);
  expect(a.y + a.height).toBeGreaterThan(b.y);
  await view(page, 'Agenda');
  for (const t of ['Dentist', 'Haircut']) await expect(rows(page, t)).toContainText('Overlaps');
});

test('a time that ends before it starts is caught, and one past midnight is fine', async ({ page }) => {
  await start(page);
  await page.keyboard.press('p');
  const form = page.getByRole('dialog', { name: 'New appointment' });
  await form.getByRole('button', { name: 'Add appointment' }).click();
  await expect(form.getByLabel('Title')).toHaveAttribute('aria-invalid', 'true');
  await expect(form.getByText('Give it a title')).toBeVisible();
  await form.getByLabel('Title').fill('Night bus');
  await form.getByLabel('From').fill('4:00 PM');
  await page.keyboard.press('Tab');
  await expect(form.getByLabel('Until')).toHaveValue('4:30 PM');
  await form.getByLabel('Until').fill('3:00 PM');
  await page.keyboard.press('Tab');
  await expect(form.getByText('The end time is before the start time.')).toBeVisible();
  await form.getByRole('button', { name: 'Add appointment' }).click();
  await expect(form).toBeVisible();
  await form.getByLabel('From').fill('11:30 PM');
  await choose(page, form.getByLabel('Length'), '1 hr 30 min');
  await form.getByRole('button', { name: 'Add appointment' }).click();
  await expect(form).toBeHidden();
  await view(page, 'Week');
  await expect(onCalendar(page, 'Night bus')).toHaveCount(2);
  await view(page, 'Agenda');
  await expect(rows(page, 'Night bus').first()).toContainText('11:30 PM to 1 AM the next day');
});

test('one without a time is all day', async ({ page }) => {
  await start(page);
  await page.keyboard.press('p');
  const form = page.getByRole('dialog', { name: 'New appointment' });
  await form.getByLabel('Title').fill('Hospital day');
  await form.getByLabel('From').fill('');
  await page.keyboard.press('Tab');
  await expect(form.getByLabel('Length')).toHaveCount(0);
  await expect(form.getByLabel('Reminder')).toHaveCount(0);
  await form.getByRole('button', { name: 'Add appointment' }).click();
  await expect(form).toBeHidden();
  await view(page, 'Week');
  await expect(calendar(page).locator('.tg-all').getByRole('button', { name: /Hospital day/ })).toHaveCount(1);
  await view(page, 'Agenda');
  await expect(rows(page, 'Hospital day')).toContainText('All day');
});

test('a weekly appointment can change once, or from then on', async ({ page }) => {
  await start(page);
  await page.keyboard.press('p');
  const form = page.getByRole('dialog', { name: 'New appointment' });
  await form.getByLabel('Title').fill('Physio');
  await form.getByLabel('From').fill('4:00 PM');
  await choose(page, form.getByLabel('Repeat', { exact: true }), 'Every week');
  await form.getByRole('button', { name: 'Add appointment' }).click();
  await expect(form).toBeHidden();
  await view(page, 'Agenda');
  await expect(rows(page, 'Physio')).toHaveCount(5); // 9, 16, 23 and 30 March, 6 April
  await rows(page, 'Physio').nth(1).getByRole('button').click();
  await details(page, 'Physio').getByRole('button', { name: 'Reschedule' }).click();
  const move = page.getByRole('dialog', { name: 'Reschedule' });
  await move.getByLabel('New time').fill('5:30 PM');
  await move.getByRole('button', { name: 'Move' }).click();
  await page.getByRole('button', { name: /^Only this one/ }).click();
  await expect(rows(page, 'Physio').nth(1)).toContainText('5:30 PM');
  // The clocks go forward on 14 March in the US and 28 March in Europe. The time stays what it was.
  for (const i of [0, 2, 3, 4]) await expect(rows(page, 'Physio').nth(i)).toContainText('4 PM to 4:30 PM');
  await rows(page, 'Physio').nth(3).getByRole('button').click();
  await details(page, 'Physio').getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('button', { name: /^This and later ones/ }).click();
  await expect(rows(page, 'Physio')).toHaveCount(3);
});

test('its own reminder shows in the bell when it is time', async ({ page }) => {
  await start(page);
  await page.keyboard.press('p');
  const form = page.getByRole('dialog', { name: 'New appointment' });
  await form.getByLabel('Title').fill('Eye test');
  await form.getByLabel('From').fill('11:30 AM');
  await choose(page, form.getByLabel('Reminder'), '2 hours before');
  await form.getByRole('button', { name: 'Add appointment' }).click();
  await expect(form).toBeHidden();
  const bell = page.getByRole('button', { name: /^Notifications/ });
  await expect(bell).not.toHaveAccessibleName(/1/);
  await page.clock.runFor('26:00');
  await expect(bell).toHaveAccessibleName(/1/);
  await bell.click();
  await expect(page.getByRole('dialog').filter({ hasText: 'Eye test' })).toBeVisible();
});

test('Home shows what is next, and adds one', async ({ page }) => {
  await page.clock.install({ time: new Date(2027, 2, 9, 9, 5) });
  await home(page);
  await page.getByRole('button', { name: /Add appointment/ }).click();
  const form = page.getByRole('dialog', { name: 'New appointment' });
  await form.getByLabel('Title').fill('Orthodontist');
  await form.getByLabel('Location', { exact: true }).fill('Elm Street 12');
  await form.getByRole('button', { name: 'Add appointment' }).click();
  await expect(form).toBeHidden();
  await expect(page.locator('.home .w-event')).toContainText('Orthodontist');
  await expect(page.locator('.home .w-event')).toContainText('Elm Street 12');
});

test('they come back from a backup, repeats and reminders included', async ({ page, browser }) => {
  await start(page);
  await page.keyboard.press('p');
  const form = page.getByRole('dialog', { name: 'New appointment' });
  await form.getByLabel('Title').fill('Physio');
  await form.getByLabel('From').fill('4:00 PM');
  await form.getByLabel('Location', { exact: true }).fill('Clinic, 2nd floor');
  await choose(page, form.getByLabel('Reminder'), '1 day before');
  await choose(page, form.getByLabel('Repeat', { exact: true }), 'Every 2 weeks');
  await form.getByRole('button', { name: 'Add appointment' }).click();
  await settings(page, /Data and backup/);
  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export backup' }).click();
  const file = await readFile(await (await saved).path());

  const other = await (await browser.newContext()).newPage();
  await start(other);
  await settings(other, /Data and backup/);
  const chooser = other.waitForEvent('filechooser');
  await other.getByRole('button', { name: 'Choose a backup' }).click();
  await (await chooser).setFiles({ name: 'backup.zip', mimeType: 'application/zip', buffer: file });
  await other.getByRole('radio', { name: /Keep it and combine/ }).click();
  await other.getByRole('button', { name: 'Combine' }).click();
  await expect(other.getByRole('dialog')).toHaveCount(0);
  await settle(other);
  await other.reload();
  await go(other, 'Calendar');
  await view(other, 'Agenda');
  await expect(rows(other, 'Physio')).toHaveCount(3);
  await rows(other, 'Physio').first().getByRole('button').click();
  for (const words of ['Clinic, 2nd floor', '4 PM', 'Reminder 1 day before', 'Every 2 weeks']) await expect(details(other, 'Physio')).toContainText(words);
});

test('appointments made in version 2.0 keep working', async ({ page }) => {
  await withSample(page);
  await settle(page);
  await rewind(page, 2, { items: ['reminder'], itemTypes: ['icon'] });
  await page.reload();
  await go(page, 'Calendar');
  await view(page, 'Agenda');
  const row = rows(page, 'Dentist').first();
  await expect(row).toContainText('Appointment');
  await expect(row.locator('.ag-icon svg')).toBeVisible();
  await row.getByRole('button').click();
  await details(page, 'Dentist').getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Edit appointment' }).getByLabel('Reminder')).toContainText('Usual');
});

test('they work offline and on a phone', async ({ page, context, browserName }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await enter(page);
  await cached(page);
  // Playwright's WebKit can't reload a page offline, so there the connection goes after loading.
  if (browserName !== 'webkit') { await context.setOffline(true); await page.reload(); } else await context.setOffline(true);
  await page.getByRole('navigation', { name: 'Apps' }).getByRole('button', { name: 'Calendar' }).click();
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Appointment' }).click();
  const form = page.getByRole('dialog', { name: 'New appointment' });
  await form.getByLabel('Title').fill('Optician');
  expect(await form.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  await form.getByRole('button', { name: 'Add appointment' }).click();
  await expect(form).toBeHidden();
  await view(page, 'Agenda');
  await expect(rows(page, 'Optician').first()).toBeVisible();
  await context.setOffline(false);
});
