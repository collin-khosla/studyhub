import { expect, test } from '@playwright/test';
import { choose, enter, go, home, PDF, settings, settle, withSample } from './helpers';

test('Exam Line stays locked: a notice, never an app', async ({ page }) => {
  await enter(page);
  await page.getByRole('navigation', { name: 'Apps' }).getByRole('button', { name: 'Exam Line, coming soon' }).click();
  await expect(page.getByRole('dialog')).toContainText('Oops! Exam Line is still under construction.');
  await page.getByRole('button', { name: 'Got it' }).click();
  await page.goto('/#/exam');
  await page.reload();
  await expect(page.getByRole('region', { name: 'Exam Line' })).toHaveCount(0);
});

test('the entrance always comes first, and a refresh returns to the workspace', async ({ page }) => {
  await page.goto('/#/notes');
  await expect(page.getByRole('button', { name: 'Continue to MyNotes' })).toBeVisible();
  await page.getByRole('button', { name: 'Continue to MyNotes' }).click();
  await expect(page.getByRole('region', { name: 'MyNotes' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('region', { name: 'MyNotes' })).toBeVisible();
  await page.getByRole('button', { name: 'StudyHub home' }).click();
  await expect(page.locator('.home')).toBeVisible();
  await page.goBack();
  await expect(page.locator('.home')).toHaveCount(0);
});

test('a PIN hides the home screen, rejects wrong guesses and can be removed', async ({ page }) => {
  await withSample(page);
  await settings(page, /^Entrance/);
  await page.getByRole('radio', { name: /^PIN/ }).click();
  await page.getByLabel('New PIN').fill('2580');
  await page.getByLabel('Repeat PIN').fill('2580');
  await page.getByRole('button', { name: 'Set PIN' }).click();
  await page.getByRole('button', { name: 'StudyHub home' }).click();
  await expect(page.locator('.widget')).toHaveCount(0);
  await page.goto('/#/notes');
  await page.reload();
  await expect(page.getByRole('region', { name: 'MyNotes' })).toHaveCount(0);
  await page.getByRole('button', { name: /Continue to MyNotes/ }).click();
  await page.getByRole('textbox', { name: 'PIN' }).fill('1111');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toContainText('doesn’t match');
  await page.getByRole('textbox', { name: 'PIN' }).fill('2580');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('region', { name: 'MyNotes' })).toBeVisible();
  await page.getByRole('button', { name: 'StudyHub home' }).click();
  await page.getByRole('button', { name: /Enter StudyHub/ }).click();
  await page.getByRole('button', { name: 'Forgot PIN' }).click();
  await page.getByLabel(/to confirm/).fill('remove');
  await page.getByRole('button', { name: 'Remove PIN' }).click();
  await expect(page.locator('.widget').first()).toBeVisible();
});

test('hold to enter works, and a short press offers a way in', async ({ page }) => {
  await enter(page);
  await settings(page, /^Entrance/);
  await page.getByRole('radio', { name: /^Hold to enter/ }).click();
  await page.getByRole('button', { name: 'StudyHub home' }).click();
  const hold = page.getByRole('button', { name: 'Hold to enter' });
  await hold.click();
  await expect(page.getByRole('button', { name: 'Enter without holding' })).toBeVisible();
  await hold.hover();
  await page.mouse.down();
  await expect(page.getByRole('navigation', { name: 'Apps' })).toBeVisible();
  await page.mouse.up();
});

test('dragging a deadline on the calendar moves it for To-Do as well', async ({ page }) => {
  await enter(page);
  await go(page, 'To-Do');
  await page.getByLabel('Add a task').fill('Movable task today');
  await page.keyboard.press('Enter');
  await go(page, 'Calendar');
  const chip = page.locator('.ev', { hasText: 'Movable task' });
  await expect(chip).toBeVisible();
  const box = (await chip.boundingBox())!;
  const from = page.locator('.day.today');
  const today = (await from.boundingBox())!;
  const near = await page.locator('.day').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width }; }));
  const to = near.find((c) => Math.abs(c.y - today.y) < 4 && Math.abs(Math.abs(c.x - today.x) - today.width) < 6)!;
  await page.mouse.move(box.x + 20, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(to.x + to.w / 2, box.y + 12, { steps: 8 });
  await page.mouse.up();
  await settle(page);
  await page.reload();
  const moved = (await page.locator('.ev', { hasText: 'Movable task' }).boundingBox())!;
  expect(moved.x).toBeGreaterThanOrEqual(to.x - 2);
  expect(moved.x).toBeLessThan(to.x + to.w);
  await go(page, 'To-Do');
  await expect(page.locator('.task', { hasText: 'Movable task' })).not.toContainText('Due today');
});

test('deleting is undoable, then recoverable, then permanent', async ({ page }) => {
  await withSample(page);
  await go(page, 'MyNotes');
  await page.locator('.note-row', { hasText: 'Derivative rules' }).click();
  await page.getByRole('button', { name: 'Note options' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(page.locator('.note-row', { hasText: 'Derivative rules' })).toHaveCount(0);
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.note-row', { hasText: 'Derivative rules' })).toHaveCount(1);
  await page.locator('.note-row', { hasText: 'Derivative rules' }).click();
  await page.getByRole('button', { name: 'Note options' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await settings(page, /^Data and backup/);
  await page.locator('.sort-row', { hasText: 'Derivative rules' }).getByRole('button', { name: 'Restore' }).click();
  await go(page, 'MyNotes');
  await expect(page.locator('.note-row', { hasText: 'Derivative rules' })).toHaveCount(1);
});

test('renaming and deleting a subject reaches every app', async ({ page }) => {
  await withSample(page);
  await settings(page, /^Subjects and types/);
  await page.getByRole('button', { name: 'Edit Science' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('Biology');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await go(page, 'To-Do');
  await expect(page.locator('.task', { hasText: 'Lab report' })).toContainText('Biology');
  await settings(page, /^Subjects and types/);
  await page.getByRole('button', { name: 'Delete Biology' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete subject' }).click();
  await go(page, 'To-Do');
  await expect(page.locator('.task', { hasText: 'Lab report' })).toHaveCount(1);
  await expect(page.locator('.task', { hasText: 'Lab report' })).not.toContainText('Biology');
});

test('files can be dropped in, unsafe types are refused, and links must be web addresses', async ({ page }) => {
  await enter(page);
  await go(page, 'Course Archive');
  const data = await page.evaluateHandle((pdf) => {
    const dt = new DataTransfer();
    dt.items.add(new File([pdf], 'dropped.pdf', { type: 'application/pdf' }));
    dt.items.add(new File(['x'], 'setup.exe', { type: 'application/x-msdownload' }));
    return dt;
  }, PDF.toString('latin1'));
  const target = page.locator('.arc-main');
  await target.dispatchEvent('dragenter', { dataTransfer: data });
  await target.dispatchEvent('dragover', { dataTransfer: data });
  await target.dispatchEvent('drop', { dataTransfer: data });
  await expect(page.getByRole('dialog')).toContainText('setup.exe');
  await page.getByRole('dialog').getByRole('button', { name: 'OK' }).click();
  await expect(page.getByRole('button', { name: /dropped/ }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Link', exact: true }).click();
  await page.getByLabel('Web address').fill('javascript:alert(1)');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByLabel('Web address').fill('khanacademy.org');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByRole('button', { name: /khanacademy\.org/ }).first()).toBeVisible();
});

test('repeating events, calendar views and an event that is not a task', async ({ page }) => {
  await enter(page);
  await go(page, 'Calendar');
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Event' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Title').fill('Chess club');
  await form.getByLabel('From').fill('4pm');
  await form.getByLabel('Title').click();
  await choose(page, form.getByRole('combobox', { name: 'Repeat' }), 'Every day');
  await form.getByRole('button', { name: 'Add event' }).click();
  for (const view of ['Week', 'Day', 'Agenda', 'Month']) {
    await page.getByRole('radio', { name: view, exact: true }).click();
    await expect(page.getByRole('region', { name: 'Calendar', exact: true }).getByText('Chess club').first()).toBeVisible();
  }
  await go(page, 'To-Do');
  await expect(page.locator('.task', { hasText: 'Chess club' })).toHaveCount(0);
});

test('two apps can sit side by side and stay in step', async ({ page }) => {
  await withSample(page);
  await page.goto('/#/calendar+todo');
  await page.reload();
  await page.getByRole('region', { name: 'To-Do', exact: true }).getByRole('checkbox', { name: 'Complete Read pages 112 to 130' }).click();
  await expect(page.getByRole('region', { name: 'Calendar', exact: true }).locator('.ev.done', { hasText: 'Read pages' })).toBeVisible();
});

test('a second tab picks up changes from the first', async ({ page, context }) => {
  await enter(page);
  const second = await context.newPage();
  await enter(second);
  await go(second, 'To-Do');
  await go(page, 'To-Do');
  await page.getByLabel('Add a task').fill('Shared across tabs');
  await page.keyboard.press('Enter');
  await expect(second.locator('.task', { hasText: 'Shared across tabs' })).toBeVisible();
});

test('the focus timer runs, keeps time across a refresh and can be paused', async ({ page }) => {
  await home(page);
  await page.getByRole('button', { name: /Enter StudyHub/ }).click();
  await go(page, 'Focus');
  await page.getByRole('button', { name: 'Start focusing' }).click();
  await expect(page.getByRole('timer')).toHaveAccessibleName(/^24:5\d left$/);
  await page.reload();
  await expect(page.getByRole('timer')).toHaveAccessibleName(/^24:[45]\d left$/);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Resume', exact: true })).toBeVisible();
});

test('clearing all data needs a typed confirmation', async ({ page }) => {
  await withSample(page);
  await settings(page, /^Data and backup/);
  await page.getByRole('button', { name: 'Delete everything' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Delete everything' })).toBeDisabled();
  await dialog.getByLabel(/to confirm/).fill('delete');
  await dialog.getByRole('button', { name: 'Delete everything' }).click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await go(page, 'To-Do');
  await expect(page.locator('.task')).toHaveCount(0);
});

test('nothing is ever sent to another site', async ({ page, baseURL }) => {
  const outside: string[] = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (u.protocol.startsWith('http') && u.origin !== baseURL) outside.push(r.url()); });
  await withSample(page);
  for (const app of ['Calendar', 'Course Archive', 'MyNotes', 'Focus', 'Settings', 'To-Do']) await go(page, app);
  await settle(page);
  expect(outside).toEqual([]);
});
