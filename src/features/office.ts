import { readZip, unpack, ZipError, type ZipEntry } from '@/core/services/zip';

/**
 * Reads the words out of Word and PowerPoint files, here in the browser.
 * The result is plain data that React draws as text, so nothing inside a file can run.
 */
export interface Run { text: string; bold?: boolean; italic?: boolean }
export type Block =
  | { kind: 'heading'; level: 1 | 2 | 3; runs: Run[] }
  | { kind: 'text'; runs: Run[]; marker?: string; depth?: number }
  | { kind: 'table'; rows: Run[][][][] };
export interface Section { title: string | null; blocks: Block[] }
export interface OfficeText { sections: Section[]; cut: boolean }

/** Enough for a long essay or a full lecture. Beyond this the page itself would get slow. */
const MAX_BLOCKS = 3000, MAX_PART = 40 * 1024 * 1024;

const kids = (el: Element, name: string) => [...el.children].filter((c) => c.localName === name);
const first = (el: Element | undefined, ...path: string[]) => path.reduce<Element | undefined>((at, name) => at && kids(at, name)[0], el);
const attr = (el: Element | undefined, name: string) => (el ? [...el.attributes].find((a) => a.localName === name)?.value : undefined);
const isOn = (el: Element | undefined) => !!el && !['0', 'false', 'none'].includes(attr(el, 'val') ?? '1');

async function open(file: Blob) {
  const parts = await readZip(file);
  const load = async (e: ZipEntry | undefined) => {
    if (!e) return undefined;
    const doc = new DOMParser().parseFromString(await (await unpack(file, e, { limit: MAX_PART })).text(), 'application/xml');
    if (doc.querySelector('parsererror')) throw new ZipError('damaged entry');
    return doc.documentElement;
  };
  return { parts, load: (name: string) => load(parts.get(name)) };
}

/** Text of one paragraph. Deleted text and the older copy Word keeps of some shapes are left out. */
function runsOf(p: Element): Run[] {
  const out: Run[] = [];
  const add = (r: Run) => {
    const last = out.at(-1);
    if (last && !last.bold === !r.bold && !last.italic === !r.italic) last.text += r.text; else if (r.text) out.push(r);
  };
  const walk = (el: Element) => {
    for (const c of el.children) {
      if (['pPr', 'del', 'moveFrom', 'Fallback', 'txbxContent'].includes(c.localName)) continue;
      if (c.localName !== 'r') { walk(c); continue; }
      const style = first(c, 'rPr');
      const bold = isOn(first(style, 'b')) || attr(style, 'b') === '1', italic = isOn(first(style, 'i')) || attr(style, 'i') === '1';
      let text = '';
      for (const x of c.children) text += x.localName === 't' ? x.textContent : x.localName === 'tab' ? '\t' : ['br', 'cr'].includes(x.localName) ? '\n' : x.localName === 'noBreakHyphen' ? '-' : '';
      add({ text, bold, italic });
    }
    if (el.localName === 'p' && kids(el, 'br').length) add({ text: '\n' });
  };
  walk(p);
  return out;
}
const hasText = (runs: Run[]) => runs.some((r) => r.text.trim());

async function readWord(file: Blob): Promise<OfficeText> {
  const { load } = await open(file);
  const doc = await load('word/document.xml');
  const body = first(doc, 'body');
  if (!body) throw new ZipError('not a document');
  const styles = await load('word/styles.xml'), numbering = await load('word/numbering.xml');

  // Style ids are translated in other languages. Their built-in names are not.
  const headings = new Map<string, 1 | 2 | 3>();
  for (const s of styles ? kids(styles, 'style') : []) {
    const name = attr(first(s, 'name'), 'val')?.toLowerCase() ?? '';
    const level = name === 'title' ? 1 : Number(/^heading (\d)/.exec(name)?.[1] ?? 0);
    if (level) headings.set(attr(s, 'styleId') ?? '', Math.min(3, level) as 1 | 2 | 3);
  }
  const lists = new Map<string, Element>();
  const abstract = new Map((numbering ? kids(numbering, 'abstractNum') : []).map((a) => [attr(a, 'abstractNumId'), a]));
  for (const n of numbering ? kids(numbering, 'num') : []) { const a = abstract.get(attr(first(n, 'abstractNumId'), 'val')); if (a) lists.set(attr(n, 'numId') ?? '', a); }
  const counters = new Map<string, number[]>();
  const markerOf = (list: string, depth: number) => {
    const level = lists.has(list) ? kids(lists.get(list)!, 'lvl').find((l) => attr(l, 'ilvl') === String(depth)) : undefined;
    const format = attr(first(level, 'numFmt'), 'val') ?? 'bullet';
    if (format === 'bullet' || format === 'none') return '•';
    const at = (counters.get(list) ?? []).slice(0, depth + 1);
    at[depth] = (at[depth] ?? Number(attr(first(level, 'start'), 'val') ?? 1) - 1) + 1;
    counters.set(list, at);
    const n = at[depth];
    return `${format.endsWith('Letter') && n <= 26 ? String.fromCharCode((format[0] === 'u' ? 64 : 96) + n) : n}.`;
  };

  const blocks: Block[] = [];
  let cut = false;
  const read = (host: Element) => {
    for (const el of host.children) {
      if (blocks.length >= MAX_BLOCKS) { cut = true; return; }
      if (el.localName === 'sdt') { const inner = first(el, 'sdtContent'); if (inner) read(inner); }
      else if (el.localName === 'tbl') blocks.push({ kind: 'table', rows: kids(el, 'tr').map((r) => kids(r, 'tc').map((c) => [...c.getElementsByTagNameNS('*', 'p')].map(runsOf))) });
      else if (el.localName === 'p') {
        const runs = runsOf(el), look = first(el, 'pPr');
        if (!hasText(runs)) continue;
        const level = headings.get(attr(first(look, 'pStyle'), 'val') ?? '');
        const num = first(look, 'numPr'), list = attr(first(num, 'numId'), 'val');
        const depth = Math.min(8, Number(attr(first(num, 'ilvl'), 'val') ?? 0));
        blocks.push(level ? { kind: 'heading', level, runs } : { kind: 'text', runs, ...(list && list !== '0' && { marker: markerOf(list, depth), depth }) });
      }
    }
  };
  read(body);
  return { sections: [{ title: null, blocks }], cut };
}

async function readSlides(file: Blob): Promise<OfficeText> {
  const { parts, load } = await open(file);
  const deck = await load('ppt/presentation.xml');
  const links = await load('ppt/_rels/presentation.xml.rels');
  if (!deck) throw new ZipError('not a presentation');
  // Slides are numbered in the order they were made. The deck's own list has the order they are shown in.
  const targets = new Map((links ? kids(links, 'Relationship') : []).map((r) => [attr(r, 'Id'), `ppt/${(attr(r, 'Target') ?? '').replace(/^\/?(ppt\/)?/, '')}`]));
  const ids = [...(first(deck, 'sldIdLst')?.children ?? [])].map((s) => [...s.attributes].find((a) => a.localName === 'id' && a.prefix)?.value);
  const order = ids.map((id) => targets.get(id)).filter((n): n is string => !!n && parts.has(n));
  const sections: Section[] = [];
  let total = 0;
  for (const name of order) {
    if (total >= MAX_BLOCKS) return { sections, cut: true };
    const slide = (await load(name))!;
    const blocks: Block[] = [];
    let title: string | null = null;
    for (const shape of slide.getElementsByTagNameNS('*', 'sp')) {
      const lines = [...(first(shape, 'txBody')?.children ?? [])].filter((c) => c.localName === 'p');
      const role = attr(first(shape, 'nvSpPr', 'nvPr', 'ph'), 'type');
      if (['sldNum', 'dt', 'ftr'].includes(role ?? '')) continue;
      if (title === null && (role === 'title' || role === 'ctrTitle')) { title = lines.map((p) => runsOf(p).map((r) => r.text).join('')).join(' ').trim() || null; continue; }
      for (const p of lines) { const runs = runsOf(p); if (hasText(runs)) blocks.push({ kind: 'text', runs, depth: Math.min(8, Number(attr(first(p, 'pPr'), 'lvl') ?? 0)) }); }
    }
    for (const t of slide.getElementsByTagNameNS('*', 'tbl')) blocks.push({ kind: 'table', rows: kids(t, 'tr').map((r) => kids(r, 'tc').map((c) => [...c.getElementsByTagNameNS('*', 'p')].map(runsOf))) });
    total += blocks.length + 1;
    sections.push({ title: title ?? '', blocks });
  }
  return { sections, cut: false };
}

export const canReadOffice = (ext: string) => ext === 'docx' || ext === 'pptx';
export const readOffice = (file: Blob, ext: string) => (ext === 'pptx' ? readSlides(file) : readWord(file));
