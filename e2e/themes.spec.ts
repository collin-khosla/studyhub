import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { enter, go, home, openConsole, panel, settings, withSample } from './helpers';

const FAMILIES = [['paper', 'Paper and Board', ['light', 'dark']], ['midnight', 'Midnight', ['dark']], ['ocean', 'Ocean', ['light', 'dark']], ['forest', 'Forest', ['light', 'dark']], ['lavender', 'Lavender', ['light', 'dark']], ['rose', 'Rose', ['light', 'dark']]] as const;
/** By position, because a card's buttons name the variant that is picked. */
const card = (page: Page, name: string) => page.getByRole('list', { name: 'Themes' }).getByRole('listitem').nth(FAMILIES.findIndex((f) => f[1] === name));
const html = (page: Page) => page.locator('html');
const apply = async (page: Page, family: string, name: string, scheme: string) => {
  const c = card(page, name);
  if (family !== 'midnight') await c.getByRole('button', { name: scheme === 'light' ? 'Light' : 'Dark', exact: true }).click();
  const button = c.locator('.theme-do button').last();
  if (await button.isEnabled()) await button.click();
  await expect(html(page)).toHaveAttribute('data-family', family);
  await expect(html(page)).toHaveAttribute('data-theme', scheme);
};
const readable = async (page: Page, where: string) => {
  await page.waitForTimeout(400); // Let transitions finish, or contrast is measured mid-fade.
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect.soft(violations.map((v) => `${where}: ${v.id} ${v.nodes.slice(0, 3).map((n) => `${n.target.join(' ')} ${n.any[0]?.message ?? ''}`).join(' | ')}`)).toEqual([]);
};

for (const [family, name, schemes] of FAMILIES)
  for (const scheme of schemes)
    test(`${name}, ${scheme}: applies everywhere, lasts, and can be read`, async ({ page }) => {
      await withSample(page);
      await settings(page, /^Appearance/);
      await apply(page, family, name, scheme);
      await readable(page, 'settings');
      await go(page, 'Calendar');
      await readable(page, 'month');
      await page.getByRole('radio', { name: 'Week', exact: true }).click();
      await readable(page, 'week');
      await go(page, 'To-Do');
      await readable(page, 'to-do');
      // The colors have to be right before the app has loaded, not only after.
      await page.route('**/assets/*.js', (r) => r.abort());
      await page.reload({ waitUntil: 'commit' });
      await expect(html(page)).toHaveAttribute('data-family', family);
      await expect(html(page)).toHaveAttribute('data-theme', scheme);
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await page.reload();
      await expect(page.getByRole('navigation', { name: 'Apps' })).toBeVisible();
      await expect(html(page)).toHaveAttribute('data-family', family);
      await page.evaluate(() => { location.hash = '#/'; });
      await expect(page.locator('.home')).toBeVisible();
      await readable(page, 'home');
    });

test('a theme can be tried out all over the app before deciding', async ({ page }) => {
  await enter(page);
  await settings(page, /^Appearance/);
  await card(page, 'Forest').getByRole('button', { name: /^Preview/ }).click();
  await expect(html(page)).toHaveAttribute('data-family', 'forest');
  await go(page, 'MyNotes');
  const bar = page.getByRole('region', { name: 'Theme preview' });
  await bar.getByRole('button', { name: 'Stop' }).click();
  await expect(html(page)).toHaveAttribute('data-family', 'paper');
  await settings(page, /^Appearance/);
  await card(page, 'Rose').getByRole('button', { name: /^Preview/ }).click();
  await page.reload();
  await expect(html(page)).toHaveAttribute('data-family', 'paper');
  await card(page, 'Rose').getByRole('button', { name: /^Preview/ }).click();
  await bar.getByRole('button', { name: 'Keep it' }).click();
  await page.reload();
  await expect(html(page)).toHaveAttribute('data-family', 'rose');
  await page.getByRole('button', { name: 'Reset theme' }).click();
  await expect(html(page)).toHaveAttribute('data-family', 'paper');
});

test('the theme follows the system, unless told not to', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await enter(page);
  await settings(page, /^Appearance/);
  await card(page, 'Lavender').getByRole('button', { name: /^Apply/ }).click();
  await expect(html(page)).toHaveAttribute('data-theme', 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(html(page)).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('meta[name=theme-color]')).toHaveAttribute('content', /#e6e1f0/i);
});

test('high contrast works in every theme, and can come from the system', async ({ page }) => {
  await withSample(page);
  await settings(page, /^Appearance/);
  await page.getByRole('radiogroup', { name: 'Contrast' }).getByRole('radio', { name: 'High' }).click();
  await expect(html(page)).toHaveAttribute('data-contrast', 'high');
  for (const [family, name, schemes] of FAMILIES) { await apply(page, family, name, schemes[0]); await readable(page, `${name}, high contrast`); }
  await page.getByRole('radiogroup', { name: 'Contrast' }).getByRole('radio', { name: 'Match system' }).click();
  await expect(html(page)).not.toHaveAttribute('data-contrast', 'high');
  await page.emulateMedia({ contrast: 'more' });
  await expect(html(page)).toHaveAttribute('data-contrast', 'high');
});

test('accent, density and text size work together with a theme', async ({ page }) => {
  await enter(page);
  await settings(page, /^Appearance/);
  await apply(page, 'ocean', 'Ocean', 'light');
  const accent = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent-raw').trim().toLowerCase());
  expect(await accent()).toBe('#0f6fb5');
  await page.getByRole('radio', { name: 'Compact' }).click();
  await page.getByRole('radio', { name: 'Larger' }).click();
  await page.reload();
  await expect(html(page)).toHaveAttribute('data-density', 'compact');
  await expect(html(page)).toHaveAttribute('data-family', 'ocean');
  expect(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize))).toBeGreaterThan(17);
});

for (const [size, width, height] of [['phone', 375, 720], ['tablet', 820, 1180], ['laptop', 1280, 800]] as const)
  test(`the gallery and the console fit a ${size}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await home(page);
    await page.getByRole('button', { name: /Enter StudyHub/ }).click();
    await expect(page.locator('.home')).toHaveCount(0);
    const fits = async (where: string) => {
      await page.waitForTimeout(250);
      const wide = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll<HTMLElement>('.set-body')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => `${e.className || 'page'} ${e.scrollWidth}>${e.clientWidth}`));
      expect.soft(wide, where).toEqual([]);
    };
    await page.evaluate(() => { location.hash = '#/settings'; });
    await fits('gallery');
    const section = async (name: RegExp) => { if (width < 680) await page.getByRole('button', { name: 'All settings' }).click(); await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name }).click(); };
    await section(/^Creator/);
    await fits('sign-in');
    await page.getByLabel('Administrator password').fill(process.env.STUDYHUB_ADMIN_PASSWORD!);
    await page.keyboard.press('Enter');
    for (const name of ['Overview', 'Data', 'Appearance and themes', 'Diagnostics', 'Creator tools', 'Defaults and categories', 'Activity']) { await panel(page, name); await fits(name); }
  });

for (const scheme of ['light', 'dark'] as const)
  test(`the console is accessible, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await withSample(page);
    await settings(page, /^Creator & Admin Console/);
    await expect(page.getByLabel('Administrator password')).toBeVisible();
    await readable(page, 'sign-in');
    await openConsole(page);
    for (const name of ['Overview', 'Data', 'Appearance and themes', 'Diagnostics', 'Creator tools', 'Defaults and categories', 'Activity']) {
      await panel(page, name);
      if (name === 'Data') { await page.getByRole('button', { name: 'Run the check' }).click(); await expect(page.getByRole('list', { name: 'Results' })).toBeVisible(); }
      if (name === 'Appearance and themes') { await page.getByRole('button', { name: 'Check every theme' }).click(); await expect(page.getByRole('region', { name: 'Contrast results' })).toBeVisible(); }
      await readable(page, name);
    }
  });
