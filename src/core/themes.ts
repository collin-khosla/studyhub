/**
 * The theme families. Only names live here: the colors are design tokens in styles/tokens.css and
 * styles/themes.css, under the same ids, and previews are drawn with those same tokens.
 */
export type Mode = 'light' | 'dark' | 'system';
export type Scheme = 'light' | 'dark';
export interface Family { id: string; name: string; about: string; /** What each variant is called. A family without one doesn't have it. */ light?: string; dark?: string; /** The accent that comes with it, as in the stylesheet. */ accent: string }

export const FAMILY_IDS = ['paper', 'midnight', 'ocean', 'forest', 'lavender', 'rose'] as const;
export type FamilyId = (typeof FAMILY_IDS)[number];
export const FAMILIES: (Family & { id: FamilyId })[] = [
  { id: 'paper', name: 'Paper and Board', about: 'The originals. Ballpoint on cool paper by day, chalk on slate by night.', light: 'Paper', dark: 'Board', accent: '#2F55D4' },
  { id: 'midnight', name: 'Midnight', about: 'Close to black, with a clear indigo accent. Made for late evenings.', dark: 'Midnight', accent: '#5B6CF0' },
  { id: 'ocean', name: 'Ocean', about: 'Pale sea-glass blue, or deep water after dark.', light: 'Light', dark: 'Dark', accent: '#0F6FB5' },
  { id: 'forest', name: 'Forest', about: 'Soft moss and lichen, or a clearing at dusk.', light: 'Light', dark: 'Dark', accent: '#23774A' },
  { id: 'lavender', name: 'Lavender', about: 'Quiet violet with cool, even light.', light: 'Light', dark: 'Dark', accent: '#6A4BC4' },
  { id: 'rose', name: 'Rose', about: 'Warm, muted pink that stays out of the way.', light: 'Light', dark: 'Dark', accent: '#B83A68' },
];
export const familyOf = (id: FamilyId) => FAMILIES.find((f) => f.id === id) ?? FAMILIES[0];
export const modesOf = (id: FamilyId): Mode[] => { const f = familyOf(id); return f.light && f.dark ? ['light', 'dark', 'system'] : [f.dark ? 'dark' : 'light']; };

/** Light or dark, once the family, the person's choice and the system have all been asked. */
export const schemeOf = (id: FamilyId, mode: Mode, systemDark: boolean): Scheme => {
  const f = familyOf(id);
  if (!f.light) return 'dark';
  if (!f.dark) return 'light';
  return mode === 'system' ? (systemDark ? 'dark' : 'light') : mode;
};
/** Desk colors [light, dark], for painting the page before the stylesheet arrives. index.html carries a copy, and a test compares all three. */
export const DESKS: Record<FamilyId, [string, string]> = {
  paper: ['#e3e8e6', '#0e1412'], midnight: ['#040409', '#040409'], ocean: ['#d6e7f0', '#05131d'], forest: ['#dde8db', '#09140c'], lavender: ['#e6e1f0', '#130e1c'], rose: ['#f0dfe1', '#1a0d10'],
};
/** "Ocean, dark", "Board", "Midnight". */
export const themeName = (id: FamilyId, mode: Mode): string => {
  const f = familyOf(id);
  if (!f.light || !f.dark) return f.name;
  if (mode === 'system') return `${f.name}, matching the system`;
  const variant = f[mode]!;
  return ['Light', 'Dark'].includes(variant) ? `${f.name}, ${variant.toLowerCase()}` : variant;
};
