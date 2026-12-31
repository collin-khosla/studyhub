import { PALETTE } from '@/core/schema';
import { FAMILIES, type FamilyId, type Scheme } from '@/core/themes';

/** Measures contrast in the real theme, as the browser draws it, so derived colors are included. */
export interface Measure { pair: string; ratio: number; needs: number }
export interface ThemeResult { family: FamilyId; name: string; scheme: Scheme; high: boolean; measured: number; lowest: Measure; failing: Measure[] }

const lum = ([r, g, b]: number[]) => { const f = (v: number) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
export const ratioOf = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

const TEXT: [string, string[]][] = [
  ['--ink', ['--desk', '--sheet', '--surface', '--well']], ['--ink-2', ['--desk', '--sheet', '--surface', '--well']], ['--ink-3', ['--sheet', '--surface', '--well']],
  ['--accent-ink', ['--sheet', '--surface', '--accent-soft']], ['--on-accent', ['--accent']], ['--on-mark', ['--mark']],
  ['--alert', ['--sheet', '--surface', '--alert-soft']], ['--warn', ['--sheet', '--warn-soft']], ['--good', ['--sheet', '--good-soft']], ['--ink', ['--warn-soft', '--alert-soft', '--accent-soft']],
];
const EDGES: [string, string[]][] = [['--ctl-line', ['--sheet', '--surface']], ['--accent', ['--sheet', '--surface', '--desk']]];

/** Reads colors by painting them, because a computed value can come back in any color space. */
const reader = (theme: { family: string; scheme: string; high: boolean }) => {
  const host = document.createElement('div');
  Object.assign(host.dataset, { family: theme.family, theme: theme.scheme, ...(theme.high && { contrast: 'high' }) });
  host.hidden = true;
  const box = host.appendChild(document.createElement('i'));
  const spot = box.appendChild(document.createElement('i'));
  document.body.append(host);
  const paint = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })!;
  const read = (value: string): number[] => {
    spot.style.color = value;
    paint.fillStyle = '#000';
    paint.fillStyle = getComputedStyle(spot).color;
    paint.fillRect(0, 0, 1, 1);
    return [...paint.getImageData(0, 0, 1, 1).data].slice(0, 3);
  };
  return { read, tint: (hex: string | null) => { box.className = hex ? 'tone' : ''; if (hex) box.style.setProperty('--c', hex); else box.style.removeProperty('--c'); }, done: () => host.remove() };
};

export function auditTheme(family: FamilyId, scheme: Scheme, high = false): ThemeResult {
  const r = reader({ family, scheme, high });
  const all: Measure[] = [];
  const check = (pairs: [string, string[]][], needs: number, label = '') => {
    for (const [fg, grounds] of pairs) for (const bg of grounds) all.push({ pair: `${label}${fg.slice(2)} on ${bg.slice(2)}`, ratio: ratioOf(r.read(`var(${fg})`), r.read(`var(${bg})`)), needs });
  };
  check(TEXT, high ? 7 : 4.5);
  check(EDGES, 3);
  // Every color a subject or a type can have, as chips and as calendar blocks.
  for (const { hex, name } of PALETTE) {
    r.tint(hex);
    check([['--c-ink', ['--c-soft', '--sheet']], ['--on-c', ['--c-solid']]], high ? 7 : 4.5, `${name}: `);
    check([['--c-solid', ['--sheet']]], 3, `${name}: `);
  }
  r.done();
  const margin = (m: Measure) => m.ratio / m.needs;
  return { family, name: FAMILIES.find((f) => f.id === family)!.name, scheme, high, measured: all.length, lowest: [...all].sort((a, b) => margin(a) - margin(b))[0], failing: all.filter((m) => m.ratio < m.needs - 0.005) };
}
export const auditAll = (): ThemeResult[] =>
  FAMILIES.flatMap((f) => (['light', 'dark'] as const).filter((s) => f[s]).flatMap((s) => [auditTheme(f.id, s), auditTheme(f.id, s, true)]));

export const TOKENS = ['--desk', '--sheet', '--surface', '--well', '--line', '--line-strong', '--ctl-line', '--ink', '--ink-2', '--ink-3', '--accent', '--accent-ink', '--accent-soft', '--on-accent', '--mark', '--alert', '--warn', '--good'];
/** What a theme's tokens come out as, for looking at in the console. */
export function readTokens(family: FamilyId, scheme: Scheme, high: boolean): { token: string; hex: string }[] {
  const r = reader({ family, scheme, high });
  const out = TOKENS.map((token) => ({ token, hex: `#${r.read(`var(${token})`).map((v) => v.toString(16).padStart(2, '0')).join('')}` }));
  r.done();
  return out;
}
