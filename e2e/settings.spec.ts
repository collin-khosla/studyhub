import { expect, test } from '@playwright/test';
import { choose, enter, go, home, settings, settle, withSample } from './helpers';

test('removing the examples leaves your own work alone, and asks about examples you changed', async ({ page }) => {
  await withSample(page);
  await go(page, 'To-Do');
  await page.getByLabel('Add a task').fill('My own essay tomorrow');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: /^Read pages 112 to 130/ }).first().click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const form = page.getByRole('dialog', { name: /^Edit/ });
  await form.getByLabel('Title').fill('Read pages 112 to 140');
  await form.getByRole('button', { name: 'Save changes' }).click();
  await expect(form).toBeHidden();
  await settle(page);

  await page.goto('about:blank');
  await home(page);
  await page.getByRole('button', { name: 'Remove examples' }).click();
  const ask = page.getByRole('dialog', { name: 'Remove the examples?' });
  await expect(ask).toContainText('You’ve changed one example');
  await ask.getByRole('button', { name: 'Keep the changed one' }).click();
  await expect(page.getByText('Examples removed.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove examples' })).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: /Enter StudyHub/ }).click();
  await go(page, 'To-Do');
  await expect(page.locator('.todo-scroll')).toContainText('My own essay');
  await expect(page.locator('.todo-scroll')).toContainText('Read pages 112 to 140');
  await expect(page.locator('.todo-scroll')).not.toContainText('Vocabulary practice');
});

test('the calendar opens in the view chosen in Settings', async ({ page }) => {
  await enter(page);
  await go(page, 'Calendar');
  await expect(page.getByRole('radio', { name: 'Month', exact: true })).toBeChecked();
  await settings(page, /^Calendar/);
  await page.getByRole('radiogroup', { name: 'Default view' }).getByRole('radio', { name: 'Agenda' }).click();
  await go(page, 'Calendar');
  await expect(page.getByRole('radio', { name: 'Agenda', exact: true })).toBeChecked();
});

test('notifications ask only when turned on, and then name the event and its place', async ({ page }) => {
  await page.clock.install({ time: new Date(2027, 2, 9, 9, 50) });
  await page.addInitScript(() => {
    const seen = { asked: 0, shown: [] as string[] };
    class Fake extends EventTarget {
      static permission = sessionStorage.getItem('allowed') ?? 'default';
      static requestPermission() { seen.asked++; Fake.permission = 'granted'; sessionStorage.setItem('allowed', 'granted'); return Promise.resolve('granted'); }
      constructor(title: string, o?: NotificationOptions) { super(); seen.shown.push(`${title} | ${o?.body ?? ''}`); }
      close() {}
    }
    Object.assign(window, { Notification: Fake, seen });
  });
  const seen = () => page.evaluate(() => (window as unknown as { seen: { asked: number; shown: string[] } }).seen);
  await enter(page);
  for (const app of ['Calendar', 'To-Do', 'Focus']) await go(page, app);
  expect((await seen()).asked).toBe(0);

  await settings(page, /^Focus and alerts/);
  const toggle = page.getByRole('switch', { name: 'System notifications' });
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  expect((await seen()).asked).toBe(1);
  await choose(page, page.getByRole('combobox', { name: 'Remind me' }), '15 min before');

  await go(page, 'Calendar');
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Event' }).click();
  const form = page.getByRole('dialog', { name: 'New event' });
  await form.getByLabel('Title').fill('Guest speaker');
  await form.getByLabel('From').fill('10:30');
  await form.getByLabel('Location', { exact: true }).fill('Main hall');
  await form.getByRole('button', { name: 'Add event' }).click();
  await expect(form).toBeHidden();
  await page.clock.runFor('05:00');
  expect((await seen()).shown).toEqual([]);
  await page.clock.runFor('25:00');
  await expect.poll(async () => (await seen()).shown.length).toBeGreaterThan(0);
  const { shown } = await seen();
  expect(shown.join()).toContain('Guest speaker');
  expect(shown.join()).toContain('Main hall');
  expect(shown.filter((s) => s.includes('Guest speaker'))).toHaveLength(1);
});

test('a phone can close an event’s sheet without the Escape key', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await withSample(page);
  await page.getByRole('navigation', { name: 'Apps' }).getByRole('button', { name: 'Calendar' }).click();
  await page.getByRole('radio', { name: 'Agenda', exact: true }).click();
  await page.locator('.ag-row', { hasText: 'Biology lecture' }).first().getByRole('button').first().click();
  const sheet = page.getByRole('dialog', { name: 'Biology lecture' });
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(sheet).toHaveCount(0);
});
