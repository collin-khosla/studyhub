import { create } from 'zustand';
import { storageKey } from '../env';

/** Things that work but may still change. Off unless turned on in the Creator console, in this browser only. */
export const FLAGS = {
  busyShading: { name: 'Busy-day shading', about: 'Month view shades each day by how much is on it.' },
  smoothSwitching: { name: 'Cross-fade between apps', about: 'Fades from one app to the next in browsers that support view transitions. Off with reduced motion.' },
} as const;
export type Flag = keyof typeof FLAGS;

const KEY = storageKey('flags');
const load = (): Record<Flag, boolean> => {
  let on: unknown = null;
  try { on = JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { /* All off. */ }
  return Object.fromEntries(Object.keys(FLAGS).map((f) => [f, (on as Record<string, unknown> | null)?.[f] === true])) as Record<Flag, boolean>;
};
export const useFlags = create<Record<Flag, boolean>>()(() => load());
export const setFlag = (flag: Flag, on: boolean) => {
  useFlags.setState({ [flag]: on });
  try { localStorage.setItem(KEY, JSON.stringify(useFlags.getState())); } catch { /* Applies until the tab closes. */ }
};
