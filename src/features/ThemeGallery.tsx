import { Check, Eye } from 'lucide-react';
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { defaults, prefs, setPref, usePrefs } from '@/core/preferences';
import { FAMILIES, familyOf, modesOf, schemeOf, themeName, type FamilyId, type Mode, type Scheme } from '@/core/themes';
import { Button, cx, toast } from '@/ui';

export interface Look { family: FamilyId; theme: Mode }
/** A theme being tried on. Never stored, so a reload is always back to the chosen one. */
export const useThemeTrial = create<{ look: Look | null }>()(() => ({ look: null }));
const tryOn = (look: Look | null) => useThemeTrial.setState({ look });

/** Applies a theme with an undo. An accent someone picked for themselves stays. */
export function applyTheme(look: Look) {
  const { family, theme, accentMode } = prefs().appearance;
  tryOn(null);
  if (family === look.family && theme === look.theme) return;
  setPref('appearance', { family: look.family, theme: look.theme });
  toast(`Theme: ${themeName(look.family, look.theme)}${accentMode === 'custom' ? '. Your own accent color stays.' : ''}`, { action: { label: 'Undo', run: () => setPref('appearance', { family, theme }) } });
}
export const restoreThemeDefaults = (to = defaults().appearance) => {
  const before = prefs().appearance;
  tryOn(null);
  const { family, theme, accentMode, accent, contrast, backdrop } = to;
  setPref('appearance', { family, theme, accentMode, accent, contrast, backdrop });
  toast('Theme reset', { action: { label: 'Undo', run: () => setPref('appearance', before) } });
};

const systemDark = () => matchMedia('(prefers-color-scheme: dark)');
export function useSystemDark() {
  const [dark, setDark] = useState(() => systemDark().matches);
  useEffect(() => { const q = systemDark(), on = () => setDark(q.matches); q.addEventListener('change', on); return () => q.removeEventListener('change', on); }, []);
  return dark;
}

/** A small workspace drawn with the theme's own tokens, so it can't differ from the real thing. */
export const ThemeArt = ({ family, scheme }: { family: FamilyId; scheme: Scheme }) => (
  <span className="theme-art" data-family={family} data-theme={scheme} aria-hidden>
    <span className="ta-dock"><i /><i /><i /></span>
    <span className="ta-sheet"><b /><i className="ta-mark" /><i /><i className="short" /><em /></span>
  </span>
);

const MODES: Record<Mode, string> = { light: 'Light', dark: 'Dark', system: 'System' };

export function ThemeGallery({ look, onApply = applyTheme, action = 'Apply', current = 'In use' }: { look?: Look; onApply?: (l: Look) => void; action?: string; current?: string }) {
  const own = usePrefs((p) => p.appearance);
  const used = look ?? own;
  const trial = useThemeTrial((s) => s.look);
  const dark = useSystemDark();
  const [picked, setPicked] = useState<Partial<Record<FamilyId, Mode>>>({});
  return (
    <ul className="gallery" aria-label="Themes">
      {FAMILIES.map((f) => {
        const modes = modesOf(f.id);
        const mode = modes.length === 1 ? modes[0] : (picked[f.id] ?? used.theme);
        const on = used.family === f.id && (modes.length === 1 || used.theme === mode);
        const trying = trial?.family === f.id && trial.theme === mode;
        const next = { family: f.id, theme: modes.length === 1 ? used.theme : mode };
        const named = themeName(f.id, mode);
        return (
          <li key={f.id} className={cx('theme-card', used.family === f.id && 'on')}>
            <ThemeArt family={f.id} scheme={schemeOf(f.id, mode, dark)} />
            <div className="theme-text"><h4>{f.name}{used.family === f.id && <span className="chip good"><Check size={12} strokeWidth={3} aria-hidden />{current}</span>}</h4><p>{f.about}</p></div>
            {modes.length > 1 ? (
              <div className="seg fill" role="group" aria-label={`${f.name} variant`}>{modes.map((m) => <button key={m} type="button" aria-pressed={m === mode} data-state={m === mode ? 'on' : 'off'} onClick={() => { setPicked({ ...picked, [f.id]: m }); if (trial?.family === f.id) tryOn({ family: f.id, theme: m }); }}>{MODES[m]}</button>)}</div>
            ) : <p className="theme-only">{MODES[mode]} only</p>}
            <div className="theme-do">
              <Button size="sm" icon={Eye} aria-label={trying ? `Stop previewing ${named}` : `Preview ${named}`} aria-pressed={trying} onClick={() => tryOn(trying ? null : next)}>{trying ? 'Stop' : 'Preview'}</Button>
              <Button size="sm" variant="primary" disabled={on} aria-label={on ? `${current}: ${named}` : `${action} ${named}`} onClick={() => onApply(next)}>{on ? current : action}</Button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Follows you through the app while a theme is being tried on, so it can be judged anywhere. */
export function ThemeTrialBar() {
  const look = useThemeTrial((s) => s.look);
  if (!look) return null;
  return (
    <div className="trial-bar" role="region" aria-label="Theme preview">
      <span role="status">Previewing <strong>{themeName(look.family, look.theme)}</strong></span>
      <Button size="sm" onClick={() => tryOn(null)}>Stop</Button><Button size="sm" variant="primary" onClick={() => applyTheme(look)}>Keep it</Button>
    </div>
  );
}
export const accentOf = (family: FamilyId) => familyOf(family).accent;
