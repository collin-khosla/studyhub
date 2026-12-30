import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { writeZip } from '../src/core/services/zip';
import { enter, go, home, settings, settle, withSample } from './helpers';

/** Makes the browser misbehave on demand, the way full disks and damaged profiles do. */
const breakable = (page: Page) => page.addInitScript(() => {
  const w = window as unknown as { full: boolean };
  w.full = false;
  const mode = () => sessionStorage.getItem('test.storage');
  const open = indexedDB.open.bind(indexedDB);
  IDBFactory.prototype.open = function (...args: Parameters<IDBFactory['open']>) {
    if (mode() === 'blocked') throw new DOMException('Refused', 'SecurityError');
    if (mode() === 'unreadable') throw new DOMException('Internal error opening backing store', 'UnknownError');
    return open(...args);
  };
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (...args: Parameters<IDBObjectStore['put']>) {
    if (w.full) throw new DOMException('Full', 'QuotaExceededError');
    return put.apply(this, args);
  };
});
const setMode = (page: Page, mode: string) => page.evaluate((m) => sessionStorage.setItem('test.storage', m), mode);
const fill = (page: Page, full: boolean) => page.evaluate((f) => { (window as unknown as { full: boolean }).full = f; }, full);
const stored = (page: Page, table: string) => page.evaluate((t) => new Promise<Record<string, unknown>[]>((done, fail) => {
  const open = indexedDB.open('studyhub');
  open.onerror = () => fail(open.error);
  open.onsuccess = () => { const q = open.result.transaction(t).objectStore(t).getAll(); q.onsuccess = () => { open.result.close(); done(q.result as Record<string, unknown>[]); }; };
}), table);
const newTask = async (page: Page, title: string) => { await page.getByLabel('Add a task').fill(title); await page.keyboard.press('Enter'); };
const upload = async (page: Page, files: { name: string; mimeType: string; buffer: Buffer }[]) => {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  await (await chooser).setFiles(files);
};
const zip = async (parts: Record<string, string>) => Buffer.from(await (await writeZip((async function* () { for (const [name, text] of Object.entries(parts)) yield { name, data: new Blob([text]), compress: true }; })())).arrayBuffer());

test('work that can’t be opened is never shown as an empty app', async ({ page }) => {
  await breakable(page);
  await enter(page);
  await go(page, 'To-Do');
  await newTask(page, 'Keep me safe');
  await expect(page.locator('.task', { hasText: 'Keep me safe' })).toBeVisible();
  await settle(page);
  await setMode(page, 'unreadable');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Your work couldn’t be opened' })).toBeVisible();
  await expect(page.getByText('hasn’t changed or deleted anything')).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'Your work couldn’t be opened' })).toBeVisible();
  await setMode(page, '');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.task', { hasText: 'Keep me safe' })).toBeVisible();
});

test('without storage, the app says so everywhere and saves once storage works', async ({ page }) => {
  await breakable(page);
  await page.goto('/');
  await setMode(page, 'blocked');
  await page.reload();
  const banner = page.getByRole('alert').filter({ hasText: 'Nothing is being saved' });
  await expect(banner).toBeVisible();
  await page.getByRole('button', { name: /Enter StudyHub/ }).click();
  await expect(page.locator('.home')).toHaveCount(0);
  await expect(banner).toBeVisible();
  await go(page, 'MyNotes');
  await page.getByRole('button', { name: 'New note' }).first().click();
  await page.getByRole('textbox', { name: 'Title' }).fill('Only in this tab');
  await expect(page.locator('.save-state')).toHaveText('Only in this tab');
  await page.waitForTimeout(800);
  await expect(page.locator('.save-state')).not.toContainText('Saved');
  await settings(page, /Data and backup/);
  await expect(page.getByText('Not saved', { exact: true })).toBeVisible();

  const copy = page.waitForEvent('download');
  await banner.getByRole('button', { name: 'Download a copy' }).click();
  expect((await copy).suggestedFilename()).toMatch(/^studyhub-recovery-.*\.zip$/);

  await setMode(page, '');
  await banner.getByRole('button', { name: 'Try again' }).click();
  await expect(banner).toHaveCount(0);
  await page.reload();
  await go(page, 'MyNotes');
  await expect(page.locator('.note-row', { hasText: 'Only in this tab' })).toBeVisible();
});

test('a full disk never swallows what was typed', async ({ page }) => {
  await breakable(page);
  await enter(page);
  await go(page, 'To-Do');
  await fill(page, true);

  await test.step('a quick task stays in its box', async () => {
    await newTask(page, 'Won’t fit');
    await expect(page.getByText(/out of space|full|storage/i).first()).toBeVisible();
    await expect(page.getByLabel('Add a task')).toHaveValue('Won’t fit');
    await expect(page.locator('.task')).toHaveCount(0);
  });
  await test.step('the form stays open with everything in it', async () => {
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Event' }).click();
    const form = page.getByRole('dialog', { name: 'New event' });
    await form.getByLabel('Title').fill('Concert');
    await form.getByLabel('Location', { exact: true }).fill('Main hall');
    await form.getByRole('button', { name: 'Add event' }).click();
    await page.waitForTimeout(400);
    await expect(form.getByLabel('Location', { exact: true })).toHaveValue('Main hall');
    await fill(page, false);
    await form.getByRole('button', { name: 'Add event' }).click();
    await expect(form).toBeHidden();
    expect((await stored(page, 'items')).map((i) => [i.title, i.location])).toEqual([['Concert', 'Main hall']]);
  });
  await test.step('a note says it isn’t saved, then saves', async () => {
    await go(page, 'MyNotes');
    await page.getByRole('button', { name: 'New note' }).first().click();
    await fill(page, true);
    await page.getByRole('textbox', { name: 'Title' }).fill('Lecture 9');
    await expect(page.locator('.save-state')).toHaveAttribute('data-state', 'failed');
    await fill(page, false);
    await page.locator('.save-state').getByRole('button').click();
    await expect(page.locator('.save-state')).toHaveText('Saved');
    expect((await stored(page, 'notes')).map((n) => n.title)).toEqual(['Lecture 9']);
  });
});

test('a note reaches the disk while typing never stops', async ({ page }) => {
  await enter(page);
  await go(page, 'MyNotes');
  await page.getByRole('button', { name: 'New note' }).first().click();
  await page.locator('.ProseMirror').click();
  const until = Date.now() + 4500;
  while (Date.now() < until) await page.keyboard.type('word ', { delay: 20 });
  expect(String((await stored(page, 'notes'))[0].text).length).toBeGreaterThan(20);
});

test('a note edited in two tabs keeps both versions', async ({ page, context }) => {
  await enter(page);
  await go(page, 'MyNotes');
  await page.getByRole('button', { name: 'New note' }).first().click();
  await page.getByRole('textbox', { name: 'Title' }).fill('Shared');
  await page.locator('.ProseMirror').click();
  await page.keyboard.type('From the start.');
  await expect(page.locator('.save-state')).toHaveText('Saved');
  await settle(page);

  const other = await context.newPage();
  await enter(other);
  await go(other, 'MyNotes');
  await other.locator('.note-row', { hasText: 'Shared' }).click();
  await other.locator('.ProseMirror').click();
  await other.keyboard.press('ControlOrMeta+End');
  await other.keyboard.type(' Added in the second tab.');
  await expect(other.locator('.save-state')).toHaveText('Saved');
  // The first tab wasn't being typed in, so it simply shows the new text.
  await expect(page.locator('.ProseMirror')).toContainText('Added in the second tab.');
  await page.locator('.ProseMirror').click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' And the first again.');
  await expect(page.locator('.save-state')).toHaveText('Saved');
  await expect(other.locator('.ProseMirror')).toContainText('From the start. Added in the second tab. And the first again.');
});

test('one timer in two tabs records one session', async ({ page, context }) => {
  await enter(page);
  await settle(page);
  // A session with a second left, as both tabs will find it.
  await page.evaluate(() => localStorage.setItem('studyhub.timer', JSON.stringify({ phase: 'work', round: 1, running: true, endsAt: Date.now() + 4000, left: 1_500_000, total: 1_500_000, itemId: null, subjectId: null })));
  const other = await context.newPage();
  await Promise.all([page.reload(), other.goto('/')]);
  await expect.poll(async () => (await stored(page, 'sessions')).length, { timeout: 12_000 }).toBe(1);
  await page.waitForTimeout(1500);
  expect(await stored(page, 'sessions')).toHaveLength(1);
});

test('a web page named .pdf is not opened', async ({ page }) => {
  await enter(page);
  await go(page, 'Course Archive');
  await upload(page, [{ name: 'Essay.pdf', mimeType: 'text/html', buffer: Buffer.from('<script>parent.document.title = "taken over"; localStorage.setItem("taken", "1")</script>') }]);
  await page.locator('.card').getByRole('button', { name: /Essay/ }).first().click();
  const preview = page.getByRole('dialog', { name: 'Essay' });
  const viewer = await page.evaluate(() => navigator.pdfViewerEnabled);
  if (viewer) await expect(preview).toContainText('its contents aren’t one');
  await expect(preview.locator('iframe')).toHaveCount(0);
  await expect(preview.getByRole('link', { name: 'Open the PDF in a new tab' })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('taken'))).toBeNull();
});

test('a mixed batch keeps the good files and explains each bad one', async ({ page }) => {
  await enter(page);
  await go(page, 'Course Archive');
  const text = (name: string, body = 'hello') => ({ name, mimeType: 'text/plain', buffer: Buffer.from(body) });
  await upload(page, [text('Reading.txt'), text('Empty.txt', ''), { name: 'Setup.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ') }, text('Essay.txt', 'other')]);
  const dialog = page.getByRole('dialog', { name: '2 files weren’t added' });
  await expect(dialog).toContainText('Empty.txt');
  await expect(dialog).toContainText('Setup.exe');
  await expect(dialog.getByRole('listitem')).toHaveCount(2);
  await dialog.getByRole('button', { name: 'OK' }).click();
  await expect(page.locator('.card')).toHaveCount(2);

  await test.step('the same file isn’t stored twice unless asked', async () => {
    await upload(page, [text('Reading copy.txt')]);
    await expect(page.getByText('Reading copy.txt is already here as “Reading”')).toBeVisible();
    await expect(page.locator('.card')).toHaveCount(2);
    await page.getByRole('button', { name: 'Add anyway' }).click();
    await expect(page.locator('.card')).toHaveCount(3);
  });
});

test('Word and PowerPoint files show their text, as text', async ({ page }) => {
  const w = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const docx = await zip({
    'word/document.xml': `<w:document ${w}><w:body><w:p><w:pPr><w:pStyle w:val="berschrift1"/></w:pPr><w:r><w:t>Cell theory</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve">All life is </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>cells</w:t></w:r><w:del><w:r><w:delText>never shown</w:delText></w:r></w:del></w:p><w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>First</w:t></w:r></w:p><w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Second &lt;img src=x onerror=alert(1)&gt;</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Nucleus</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>`,
    'word/styles.xml': `<w:styles ${w}><w:style w:styleId="berschrift1"><w:name w:val="heading 1"/></w:style></w:styles>`,
    'word/numbering.xml': `<w:numbering ${w}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`,
  });
  const p = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const slide = (title: string, body: string) => `<p:sld ${p}><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>${title}</a:t></a:r></a:p></p:txBody></p:sp><p:sp><p:nvSpPr><p:cNvPr/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:txBody><a:p><a:r><a:t>${body}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;
  const pptx = await zip({
    'ppt/presentation.xml': `<p:presentation ${p}><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId1"/></p:sldIdLst></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="slides/slide1.xml"/><Relationship Id="rId2" Target="slides/slide2.xml"/></Relationships>',
    'ppt/slides/slide1.xml': slide('Shown last', 'Made first'), 'ppt/slides/slide2.xml': slide('Shown first', 'Made last'),
  });
  const errors = await enter(page);
  await go(page, 'Course Archive');
  await upload(page, [{ name: 'Biology.docx', mimeType: '', buffer: docx }, { name: 'Deck.pptx', mimeType: '', buffer: pptx }, { name: 'Broken.docx', mimeType: '', buffer: docx.subarray(0, 300) }]);
  const open = async (name: string) => { await page.locator('.card').getByRole('button', { name: new RegExp(name) }).first().click(); return page.getByRole('dialog', { name }); };

  const word = await open('Biology');
  await expect(word.getByText('Text only.')).toBeVisible();
  await expect(word.getByRole('heading', { name: 'Cell theory' })).toBeVisible();
  await expect(word.locator('.office strong', { hasText: 'cells' })).toBeVisible();
  await expect(word.locator('.office')).toContainText('2.Second <img src=x onerror=alert(1)>');
  await expect(word.locator('.office img')).toHaveCount(0);
  await expect(word.locator('.office')).not.toContainText('never shown');
  await expect(word.getByRole('cell', { name: 'Nucleus' })).toBeVisible();
  await page.keyboard.press('Escape');

  const deck = await open('Deck');
  await expect(deck.locator('.office-slide').first()).toContainText('Shown first');
  await expect(deck.locator('.office-slide').last()).toContainText('Shown last');
  await page.keyboard.press('Escape');

  const broken = await open('Broken');
  await expect(broken).toContainText('couldn’t be previewed');
  await expect(broken.getByRole('button', { name: 'Download to open' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('replacing everything saves a backup of what was there first', async ({ page }) => {
  await withSample(page);
  await settings(page, /Data and backup/);
  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export backup' }).click();
  const path = await (await saved).path();
  await go(page, 'To-Do');
  await newTask(page, 'Made after the backup');
  await settle(page);
  await settings(page, /Data and backup/);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose a backup' }).click();
  await (await chooser).setFiles(path);
  await page.getByRole('radio', { name: /Replace it/ }).click();
  await expect(page.getByRole('checkbox', { name: 'Download a backup of what’s here first' })).toBeChecked();
  const safety = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Replace everything' }).click();
  expect((await safety).suggestedFilename()).toMatch(/^studyhub-before-import-/);
  await go(page, 'To-Do');
  await expect(page.locator('.task').first()).toBeVisible();
  await expect(page.locator('.task', { hasText: 'Made after the backup' })).toHaveCount(0);
});

test('leaving a form with something in it asks first', async ({ page }) => {
  await enter(page);
  await go(page, 'Calendar');
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Assignment' }).click();
  const form = page.getByRole('dialog', { name: 'New assignment' });
  await expect(form.getByLabel('Title')).toBeFocused();
  await form.getByLabel('Title').fill('Half written');
  await page.keyboard.press('Escape');
  const ask = page.getByRole('dialog', { name: 'Discard what you’ve entered?' }).or(page.getByRole('alertdialog', { name: 'Discard what you’ve entered?' }));
  await ask.getByRole('button', { name: 'Keep editing' }).click();
  await expect(form.getByLabel('Title')).toHaveValue('Half written');
  await page.keyboard.press('Escape');
  await ask.getByRole('button', { name: 'Discard' }).click();
  await expect(form).toBeHidden();
});

test('changing one repeat from here on leaves the earlier ones alone', async ({ page }) => {
  await home(page);
  await page.getByRole('button', { name: 'Explore with example data' }).click();
  await settle(page);
  const before = (await stored(page, 'items')).filter((i) => i.repeat && i.title === 'Biology lecture');
  expect(before).toHaveLength(1);
  await page.getByRole('button', { name: /Enter StudyHub/ }).click();
  await expect(page.locator('.home')).toHaveCount(0);
  await go(page, 'Calendar');
  const cal = page.getByRole('region', { name: 'Calendar', exact: true });
  await cal.getByRole('radio', { name: 'Agenda', exact: true }).click();
  await cal.locator('.ag-row', { hasText: 'Biology lecture' }).nth(1).getByRole('button').first().click();
  await page.getByRole('dialog', { name: 'Biology lecture' }).getByRole('button', { name: 'Edit', exact: true }).click();
  const form = page.getByRole('dialog', { name: /^Edit/ });
  await form.getByLabel('Location', { exact: true }).fill('Annex 12');
  await form.getByRole('button', { name: 'Save changes' }).click();
  await page.getByRole('button', { name: /^This and later ones/ }).click();
  await expect(form).toBeHidden();
  await expect(cal.locator('.ag-row', { hasText: 'Biology lecture' }).first()).toContainText('Science Hall 204');
  await expect(cal.locator('.ag-row', { hasText: 'Biology lecture' }).nth(1)).toContainText('Annex 12');
  const after = (await stored(page, 'items')).filter((i) => i.title === 'Biology lecture' && i.deletedAt === null);
  expect(after.map((i) => i.location).sort()).toEqual(['Annex 12', 'Science Hall 204']);
  expect(after.find((i) => i.location === 'Science Hall 204')!.id).toBe(before[0].id);
});

test('a large file is stored in pieces and comes back intact', async ({ page }) => {
  const film = Buffer.alloc(21 * 1024 * 1024);
  for (let i = 0; i < film.length; i += 1021) film[i] = i % 253;
  await enter(page);
  await go(page, 'Course Archive');
  await upload(page, [{ name: 'Experiment.bin', mimeType: 'application/octet-stream', buffer: film }]);
  await expect(page.getByText('Added Experiment')).toBeVisible();
  await page.reload();
  await page.locator('.card').getByRole('button', { name: /Experiment/ }).first().click();
  const saving = page.waitForEvent('download');
  await page.getByRole('dialog', { name: 'Experiment' }).getByRole('button', { name: 'Download', exact: true }).click();
  expect((await readFile(await (await saving).path())).equals(film)).toBe(true);
});
