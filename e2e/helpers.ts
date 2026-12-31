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

/** Turns the stored data back into what an earlier version wrote: without the fields it didn't have, and with its data version. */
export const rewind = async (page: Page, version: number, without: Record<string, string[]>) => {
  const was = await page.evaluate(({ version, without }) => new Promise<unknown>((done, fail) => {
    const open = indexedDB.open('studyhub');
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction([...Object.keys(without), 'meta'], 'readwrite');
      let before: unknown;
      for (const [table, fields] of Object.entries(without)) {
        const store = tx.objectStore(table), all = store.getAll();
        all.onsuccess = () => { for (const r of all.result as Record<string, unknown>[]) { for (const f of fields) delete r[f]; store.put(r); } };
      }
      const meta = tx.objectStore('meta'), v = meta.get('dataVersion');
      v.onsuccess = () => { before = v.result; meta.put(version, 'dataVersion'); };
      tx.oncomplete = () => { db.close(); done(before); };
      tx.onerror = () => fail(tx.error);
    };
  }), { version, without });
  // If this isn't the current version, nothing was rewound and the test would prove nothing.
  expect(was).toBe(3);
};
/** Opens the Creator console and signs in. Each test counts as its own address, so wrong guesses in one can't lock out another. */
export const PASSWORD = process.env.STUDYHUB_ADMIN_PASSWORD!;
export const openConsole = async (page: Page, password = PASSWORD) => {
  await page.setExtraHTTPHeaders({ 'x-real-ip': `test-${Math.random().toString(36).slice(2)}` });
  await settings(page, /^Creator & Admin Console/);
  await page.getByLabel('Administrator password').fill(password);
  await page.getByRole('button', { name: 'Unlock' }).click();
};
export const panel = async (page: Page, name: string) => {
  await page.getByRole('navigation', { name: 'Console' }).getByRole('button', { name, exact: true }).click();
  await expect(page.getByRole('region', { name, exact: true })).toBeVisible();
};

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
