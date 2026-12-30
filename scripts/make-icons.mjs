// Renders the StudyHub mark to the PNG sizes browsers need. Run with: npm run icons
import { writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const TOP = 'M8 13a7 7 0 0 1 7-7h18a7 7 0 0 1 7 7v2.5a3 3 0 0 1-3 3H20a3 3 0 0 0-3 3 3 3 0 0 1-3 3h-1a5 5 0 0 1-5-5z';
const BOTTOM = 'M40 35a7 7 0 0 1-7 7H15a7 7 0 0 1-7-7v-2.5a3 3 0 0 1 3-3h17a3 3 0 0 0 3-3 3 3 0 0 1 3-3h1a5 5 0 0 1 5 5z';
/** @param {number} scale how much of the tile the mark fills. Maskable icons need a wide safe zone. */
const tile = (scale, radius) => {
  const pad = (48 - 48 * scale) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" rx="${radius}" fill="#FCFDFC"/><g transform="translate(${pad} ${pad}) scale(${scale})"><path d="${TOP}" fill="#2F55D4"/><path d="${BOTTOM}" fill="#17201D"/></g></svg>`;
};
const out = (name) => new URL(`../public/${name}`, import.meta.url);
await writeFile(out('favicon.svg'), tile(0.86, 11));

const browser = await chromium.launch();
for (const [name, size, scale, radius] of [['icon-192.png', 192, 0.78, 11], ['icon-512.png', 512, 0.78, 11], ['icon-maskable-512.png', 512, 0.6, 0], ['apple-touch-icon.png', 180, 0.72, 0]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${tile(scale, radius)}`);
  await page.screenshot({ path: out(name).pathname, omitBackground: true });
}
await browser.close();
