import { expect, test, type Locator, type Page } from '@playwright/test';
import { enter, go, withSample } from './helpers';

/** What has focus, in words. */
const focused = (page: Page) => page.evaluate(() => { const e = document.activeElement as HTMLElement; return `${e.getAttribute('aria-label') ?? e.textContent ?? ''}`.trim().slice(0, 60); });
const tabTo = async (page: Page, name: RegExp, key = 'Tab') => {
  for (let i = 0; i < 80; i++) { if (name.test(await focused(page))) return; await page.keyboard.press(key); }
  throw new Error(`Never reached ${name} with ${key}`);
};

const tabInto = async (page: Page, field: Locator) => {
  for (let i = 0; i < 40; i++) { if (await field.evaluate((e) => e === document.activeElement)) return; await page.keyboard.press('Tab'); }
  throw new Error('Tab never reached the field');
};

test('an event with a location, start to finish, without a mouse', async ({ page }) => {
  await page.goto('/');
  await tabTo(page, /^Enter StudyHub/);
  await page.keyboard.press('Enter');
  await expect(page.locator('.home')).toHaveCount(0);
  await page.keyboard.press('g');
  await page.keyboard.press('c');
  await expect(page.getByRole('region', { name: 'Calendar', exact: true })).toBeVisible();
  await tabTo(page, /^New$/);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toBeVisible();
  for (const item of ['Assignment', 'Task', 'Appointment', 'Event']) { await expect(page.getByRole('menuitem', { name: item })).toBeFocused(); if (item !== 'Event') await page.keyboard.press('ArrowDown'); }
  await page.keyboard.press('Enter');
  const form = page.getByRole('dialog', { name: 'New event' });
  await expect(form.getByLabel('Title')).toBeFocused();
  await page.keyboard.type('Study group');
  await test.step('times can be typed or stepped through, and Tab carries on to the next field', async () => {
    await tabInto(page, form.getByLabel('From'));
    await page.keyboard.type('9:10');
    await page.keyboard.press('ArrowDown');
    await expect(form.getByLabel('From')).toHaveValue('9:30 AM');
    await expect(form.getByRole('option', { name: '9:30 AM' })).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Tab');
    await expect(form.getByLabel('From')).toHaveValue('9:30 AM');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement!.closest('.dialog-body') !== null)).toBe(true);
  });
  await tabInto(page, form.getByLabel('Location', { exact: true }));
  await page.keyboard.type('Library');
  await tabTo(page, /^Add event$/);
  await page.keyboard.press('Enter');
  await expect(form).toBeHidden();
  await expect(page.locator('.topbar, header').getByRole('button', { name: 'New', exact: true })).toBeFocused();

  await test.step('the month is one stop, moved through with arrows', async () => {
    await page.locator('.day-num[tabindex="0"]').focus();
    const start = await page.evaluate(() => (document.activeElement as HTMLElement).dataset.num!);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowUp');
    const moved = await page.evaluate(() => (document.activeElement as HTMLElement).dataset.num!);
    expect((Date.parse(moved) - Date.parse(start)) / 86_400_000).toBe(-6);
    await page.keyboard.press('PageDown');
    await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement).dataset.num?.slice(0, 7))).not.toBe(moved.slice(0, 7));
    expect(await page.locator('.day-num[tabindex="0"]').count()).toBe(1);
  });
  await test.step('details open, read and close, and focus returns', async () => {
    await page.keyboard.press('t');
    const chip = page.locator('.cal-main').getByRole('button', { name: /^Study group/ }).first();
    await chip.focus();
    await page.keyboard.press('Enter');
    const details = page.getByRole('dialog', { name: 'Study group' });
    await expect(details).toContainText('Library');
    await tabTo(page, /^Edit$/);
    await page.keyboard.press('Escape');
    await expect(details).toHaveCount(0);
    await expect(chip).toBeFocused();
  });
});

test('dialogs hold focus and give it back', async ({ page }) => {
  await withSample(page);
  await go(page, 'To-Do');
  const search = page.locator('.searchbar');
  await search.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('combobox', { name: 'Search everything' })).toBeFocused();
  for (let i = 0; i < 6; i++) { await page.keyboard.press('Tab'); expect(await page.evaluate(() => !!document.activeElement?.closest('[role=dialog]'))).toBe(true); }
  await page.keyboard.press('Escape');
  await expect(search).toBeFocused();
  await test.step('a question asked from another dialog returns to that dialog', async () => {
    await page.keyboard.press('n');
    await page.keyboard.type('Half an idea');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: /Discard/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByLabel('Title')).toBeFocused();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Discard' }).press('Enter');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(search).toBeFocused();
  });
});

for (const app of ['Calendar', 'To-Do', 'Course Archive', 'MyNotes', 'Focus', 'Settings']) {
  test(`${app}: every stop on the way through can be seen`, async ({ page }) => {
    await withSample(page);
    await go(page, app);
    await page.locator('#stage').focus();
    const hidden = new Set<string>();
    for (let i = 0; i < 45; i++) {
      await page.keyboard.press('Tab');
      const problem = await page.evaluate(async () => {
        const e = document.activeElement as HTMLElement | null;
        if (!e || e === document.body) return null;
        const name = `${e.tagName.toLowerCase()}.${e.className} "${(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 30)}"`;
        // Fields draw their ring as a shadow of 2px or more, which takes a moment to fade in.
        const isRinged = () => [e, e.parentElement!].some((x) => { const s = getComputedStyle(x); return (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || (x.matches('.input, .search, .quick-line, [class*=field]') && /\b[2-9]px/.test(s.boxShadow)); });
        let ringed = isRinged();
        for (let waited = 0; !ringed && waited < 1500; waited += 50) { await new Promise((r) => setTimeout(r, 50)); ringed = isRinged(); }
        const r = e.getBoundingClientRect();
        if (!ringed) return `no focus ring: ${name}`;
        const seen = r.width > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
        return seen ? null : `off screen: ${name}`;
      });
      if (problem) hidden.add(problem);
    }
    expect([...hidden]).toEqual([]);
  });
}

test('single-key shortcuts stay out of the way while typing', async ({ page }) => {
  await enter(page);
  await go(page, 'MyNotes');
  await page.getByRole('button', { name: 'New note' }).first().click();
  await page.getByRole('textbox', { name: 'Title' }).fill('');
  await page.keyboard.type('gnq?');
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('gnq?');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
