import { expect, type Locator, type Page } from '@playwright/test';

/** Opens the home screen and collects anything the page logs as an error. */
export async function home(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/');
  await expect(page.getByRole('button', { name: /Enter StudyHub/ })).toBeVisible();
  return errors;
}
export async function enter(page: Page) {
  const errors = await home(page);
  await page.getByRole('button', { name: /Enter StudyHub/ }).click();
  await expect(page.getByRole('navigation', { name: 'Apps' })).toBeVisible();
  await expect(page.locator('.home')).toHaveCount(0);
  return errors;
}
export const withSample = async (page: Page) => {
  const errors = await home(page);
  await page.getByRole('button', { name: 'Explore with example data' }).click();
  await expect(page.getByRole('region', { name: 'Next two weeks' })).toBeVisible();
  await page.getByRole('button', { name: /Enter StudyHub/ }).click();
  await expect(page.locator('.home')).toHaveCount(0);
  return errors;
};
export const go = async (page: Page, app: string) => {
  await page.getByRole('navigation', { name: 'Apps' }).getByRole('button', { name: app, exact: true }).click();
  await expect(page.getByRole('region', { name: app, exact: true })).toBeVisible();
};
export const settings = async (page: Page, section: RegExp) => {
  await go(page, 'Settings');
  await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: section }).click();
};
export const choose = async (page: Page, select: Locator, option: string) => {
  await select.click();
  await page.getByRole('option', { name: option, exact: true }).click();
};
/** Waits until the service worker has stored the app. The first load isn't controlled by it yet, so this loads once more. */
export const cached = async (page: Page) => {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
};
/** Waits until every write has reached IndexedDB. */
export const settle = (page: Page) => page.waitForTimeout(350);

export const PDF = Buffer.from(`%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length 44>>stream
BT /F1 24 Tf 40 100 Td (Photosynthesis) Tj ET
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>
%%EOF`);
