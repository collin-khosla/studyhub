import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { go, home, settings, withSample } from './helpers';

const audit = async (page: Page, where: string) => {
  await page.waitForTimeout(500); // Let transitions finish, or contrast is measured mid-fade.
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  // The workload strip repeats tasks that are listed right below it at full size, which WCAG 2.5.8 allows.
  const real = violations.map((v) => (v.id === 'target-size' ? { ...v, nodes: v.nodes.filter((n) => !n.html.includes('load-block')) } : v)).filter((v) => v.nodes.length);
  expect.soft(real.map((v) => `${where}: ${v.id} (${v.impact}) ${v.nodes.slice(0, 3).map((n) => `${n.target.join(' ')} ${n.any[0]?.message ?? n.all[0]?.message ?? ''}`).join(' | ')}`)).toEqual([]);
};

for (const theme of ['light', 'dark'] as const) {
  test.describe(`accessibility, ${theme}`, () => {
    test.use({ colorScheme: theme });
    test('home, first run and with data', async ({ page }) => {
      await home(page);
      await audit(page, 'first run');
      await page.getByRole('button', { name: 'Explore with example data' }).click();
      await expect(page.locator('.widget').first()).toBeVisible();
      await audit(page, 'home');
    });
    for (const app of ['Calendar', 'To-Do', 'Course Archive', 'MyNotes', 'Focus'])
      test(app, async ({ page }) => { await withSample(page); await go(page, app); await audit(page, app); });
    test('Calendar week and agenda', async ({ page }) => {
      await withSample(page); await go(page, 'Calendar');
      for (const v of ['Week', 'Agenda']) { await page.getByRole('radio', { name: v, exact: true }).click(); await audit(page, v); }
    });
    test('an open note', async ({ page }) => { await withSample(page); await go(page, 'MyNotes'); await page.locator('.note-row').first().click(); await audit(page, 'note'); });
    test('Insights', async ({ page }) => { await withSample(page); await page.keyboard.press('g'); await page.keyboard.press('i'); await expect(page.getByRole('region', { name: 'Insights' })).toBeVisible(); await audit(page, 'Insights'); });
    for (const sections of [[/^Appearance/, /^Workspace/, /^Home screen/, /^Entrance/, /^Subjects and types/], [/^Calendar/, /^To-Do/, /^Focus and alerts/, /^Data and backup/, /^About/]])
      test(`Settings, from ${sections[0].source.slice(1)}`, async ({ page }) => {
        await withSample(page);
        for (const s of sections) { await settings(page, s); await audit(page, String(s)); }
      });
    test('overlays', async ({ page }) => {
      await withSample(page);
      await page.keyboard.press('ControlOrMeta+k'); await page.keyboard.type('lab'); await audit(page, 'search'); await page.keyboard.press('Escape');
      await page.keyboard.press('n'); await expect(page.getByRole('dialog')).toBeVisible(); await audit(page, 'editor'); await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'All apps' }).click(); await audit(page, 'launcher'); await page.keyboard.press('Escape');
      await page.getByRole('button', { name: /Notifications/ }).click(); await audit(page, 'notifications');
    });
    test('events, their details and their choices', async ({ page }) => {
      await withSample(page); await go(page, 'Calendar');
      await page.getByRole('button', { name: 'New', exact: true }).click(); await page.getByRole('menuitem', { name: 'Event' }).click();
      await page.getByRole('dialog', { name: 'New event' }).getByLabel('Location', { exact: true }).fill('Library');
      await audit(page, 'new event'); await page.keyboard.press('Escape'); await audit(page, 'discard?'); await page.getByRole('button', { name: 'Discard' }).click();
      await page.getByRole('radio', { name: 'Agenda', exact: true }).click();
      await page.locator('.ag-row', { hasText: 'Biology lecture' }).first().getByRole('button').first().click(); await audit(page, 'event details');
    });
    test('storage problems', async ({ page }) => {
      await page.addInitScript(() => { const mode = sessionStorage.getItem('mode'); if (mode) IDBFactory.prototype.open = () => { throw new DOMException('x', mode); }; });
      await page.goto('/');
      for (const [mode, where] of [['UnknownError', 'cannot open'], ['SecurityError', 'nothing is saved']]) { await page.evaluate((m) => sessionStorage.setItem('mode', m), mode); await page.reload(); await expect(page.locator('.store-fail, .store-banner')).toBeVisible(); await audit(page, where); }
    });
    test('the import choices', async ({ page }) => {
      await withSample(page); await settings(page, /Data and backup/);
      const saved = page.waitForEvent('download'); await page.getByRole('button', { name: 'Export backup' }).click(); const path = await (await saved).path();
      const chooser = page.waitForEvent('filechooser'); await page.getByRole('button', { name: 'Choose a backup' }).click(); await (await chooser).setFiles(path);
      await page.getByRole('radio', { name: /Keep it and combine/ }).click(); await audit(page, 'combine');
      await page.getByRole('radio', { name: /Replace it/ }).click(); await audit(page, 'replace');
    });
  });
}

test('accessibility on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await withSample(page);
  for (const app of ['calendar', 'todo', 'archive', 'notes', 'focus', 'insights', 'settings']) { await page.evaluate((a) => { location.hash = `#/${a}`; }, app); await audit(page, app); }
  await page.evaluate(() => { location.hash = '#/calendar'; });
  await page.getByRole('radio', { name: 'Agenda', exact: true }).click();
  await page.locator('.ag-row', { hasText: 'Biology lecture' }).first().getByRole('button').first().click();
  await audit(page, 'event sheet');
});

for (const [name, width, height] of [['phone', 375, 720], ['large phone', 430, 932], ['tablet', 820, 1180], ['laptop', 1180, 760], ['wide', 1920, 1080]] as const) {
  test(`fits a ${name} without sideways scrolling`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await home(page);
    await page.getByRole('button', { name: 'Explore with example data' }).click();
    const fits = async (where: string) => {
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect.soft(over, where).toBeLessThanOrEqual(0);
      const wide = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.sheet, .home, .set-body, .todo-scroll, .arc-scroll, .insights-body, .note-scroll')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => `${e.className} ${e.scrollWidth}>${e.clientWidth}`));
      expect.soft(wide, where).toEqual([]);
    };
    await fits('home');
    await page.getByRole('button', { name: /Enter StudyHub/ }).click();
    for (const app of ['calendar', 'todo', 'archive', 'notes', 'focus', 'insights', 'settings']) {
      await page.evaluate((a) => { location.hash = `#/${a}`; }, app);
      await page.waitForTimeout(450);
      await fits(app);
    }
  });
}

test('a phone can add, finish and reach every app', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await home(page);
  await page.getByRole('button', { name: /Enter StudyHub/ }).click();
  const tabs = page.getByRole('navigation', { name: 'Apps' });
  await tabs.getByRole('button', { name: 'To-Do' }).click();
  await expect(page.locator('.home')).toHaveCount(0);
  await page.getByLabel('Add a task').fill('Pack lab coat today');
  await page.keyboard.press('Enter');
  await page.getByRole('checkbox', { name: 'Complete Pack lab coat' }).click();
  await expect(page.getByRole('checkbox', { name: 'Complete Pack lab coat' })).toHaveCount(0);
  await tabs.getByRole('button', { name: 'All apps' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Settings/ }).click();
  await page.getByRole('button', { name: 'All settings' }).click();
  await page.getByRole('button', { name: /^Data and backup/ }).click();
  await expect(page.getByRole('button', { name: 'Export backup' })).toBeVisible();
});

test('reduced motion removes the entrance animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await home(page);
  await page.getByRole('button', { name: /Enter StudyHub/ }).click();
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced');
  await expect(page.locator('.home')).toBeHidden();
});
