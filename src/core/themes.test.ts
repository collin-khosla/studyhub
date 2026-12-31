import { describe, expect, it } from 'vitest';
import page from '../../index.html?raw';
import admin from '../apps/settings/admin/admin.css?raw';
import calendar from '../apps/calendar/calendar.css?raw';
import settings from '../apps/settings/settings.css?raw';
import home from '../home/home.css?raw';
import shell from '../styles/shell.css?raw';
import css from '../styles/themes.css?raw';
import tokens from '../styles/tokens.css?raw';
import ui from '../styles/ui.css?raw';
import { clearDefaults, DEFAULTABLE, DEFAULTS, defaults, parseDefaults, parsePreferences, setDefault } from './preferences';
import { DESKS, FAMILIES, FAMILY_IDS, modesOf, schemeOf, themeName } from './themes';

const token = (block: string, name: string) => block.match(new RegExp(`${name}:\\s*(#[0-9a-f]{6})`, 'i'))?.[1].toLowerCase();
const block = (id: string, scheme: string) => (id === 'paper' ? tokens.match(new RegExp(`\\[data-theme='${scheme}'\\][^{]*\\{([^}]*)\\}`)) : css.match(new RegExp(`\\[data-family='${id}'\\]\\[data-theme='${scheme}'\\]\\s*\\{([^}]*)\\}`)))?.[1] ?? '';

describe('themes', () => {
  it('keeps the originals and adds five', () => expect(FAMILIES.map((f) => f.id)).toEqual([...FAMILY_IDS]));
  it.each(FAMILIES.flatMap((f) => (['light', 'dark'] as const).filter((s) => f[s]).map((s) => [f.id, s] as const)))('%s, %s: the stylesheet, the first paint and the list agree', (id, scheme) => {
    expect(token(block(id, scheme), '--desk')).toBe(DESKS[id][scheme === 'dark' ? 1 : 0]);
  });
  it.each(FAMILY_IDS)('%s has the same first color in index.html', (id) => {
    const pair = page.match(new RegExp(`\\b${id}: \\['(#\\w+)', '(#\\w+)'\\]`));
    expect(pair?.slice(1)).toEqual(DESKS[id]);
  });
  it('every variant defines the same tokens as the others', () => {
    const names = (b: string) => [...b.matchAll(/(--[\w-]+):/g)].map((m) => m[1]).sort();
    const all = FAMILIES.filter((f) => f.id !== 'paper').flatMap((f) => (['light', 'dark'] as const).filter((s) => f[s]).map((s) => names(block(f.id, s))));
    for (const list of all) expect(list).toEqual(all[0]);
    expect(all[0].length).toBeGreaterThanOrEqual(15);
  });
  it('picks light or dark from the family, the choice and the system', () => {
    expect([schemeOf('ocean', 'system', true), schemeOf('ocean', 'system', false), schemeOf('ocean', 'light', true), schemeOf('midnight', 'light', false)]).toEqual(['dark', 'light', 'light', 'dark']);
    expect(modesOf('midnight')).toEqual(['dark']);
    expect([themeName('paper', 'dark'), themeName('ocean', 'dark'), themeName('midnight', 'system')]).toEqual(['Board', 'Ocean, dark', 'Midnight']);
  });
  it('no component hardcodes a theme color', () => {
    for (const [name, sheet] of Object.entries({ shell, ui, home, settings, admin, calendar })) {
      expect(sheet.length, name).toBeGreaterThan(500);
      // The rainbow on the "other color" swatch stands for every color, in every theme.
      expect(sheet.replace(/conic-gradient\([^)]*\)/g, '').match(/#[0-9a-f]{6}\b/gi) ?? [], name).toEqual([]);
    }
  });
});

describe('preferences', () => {
  const old = { appearance: { theme: 'dark', accent: '#2F55D4', density: 'compact' }, calendar: { view: 'week' } };
  it('from 2.0 keep their look', () => {
    expect(parsePreferences(old)).toMatchObject({ appearance: { family: 'paper', theme: 'dark', accentMode: 'theme', density: 'compact', contrast: 'system' }, calendar: { view: 'week', appointmentLength: 30 } });
    expect(parsePreferences({ appearance: { theme: 'light', accent: '#AA0055' } }).appearance).toMatchObject({ accentMode: 'custom', accent: '#AA0055' });
  });
  it('ignore anything that is not a real theme', () => {
    expect(parsePreferences({ appearance: { family: 'url(x)', accent: 'red;}', contrast: 1, theme: 'dark' } }).appearance).toMatchObject({ family: 'paper', accent: DEFAULTS.appearance.accent, contrast: 'system' });
  });
  it('defaults fill gaps and never replace a choice', () => {
    setDefault('appearance.family', 'ocean');
    setDefault('calendar.view', 'agenda');
    expect(parsePreferences(null)).toMatchObject({ appearance: { family: 'ocean' }, calendar: { view: 'agenda' } });
    expect(parsePreferences(old)).toMatchObject({ appearance: { family: 'paper', theme: 'dark' }, calendar: { view: 'week' } });
    setDefault('calendar.view', undefined);
    expect(defaults().calendar.view).toBe('month');
    clearDefaults();
    expect(defaults()).toEqual(DEFAULTS);
  });
  it('defaults accept only settings that may have one, with values that make sense', () => {
    expect(parseDefaults({ 'appearance.family': 'rose', 'calendar.view': 'year', 'entrance.pin': 'x', 'profile.name': 'x', 'calendar.appointmentLength': 9999, nonsense: 1 })).toEqual({ 'appearance.family': 'rose', 'calendar.appointmentLength': 480 });
    expect(DEFAULTABLE.some((d) => /pin|name/.test(d))).toBe(false);
  });
});
