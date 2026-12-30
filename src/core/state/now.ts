import { create } from 'zustand';
import { nowTime, todayISO } from '../dates';
import type { Now } from '../services/priority';

/** One clock for the whole app. Rolls over at midnight and after waking from sleep. */
export const useNow = create<Now>()(() => ({ today: todayISO(), time: nowTime() }));
const tick = () => {
  const next = { today: todayISO(), time: nowTime() };
  const cur = useNow.getState();
  if (next.today !== cur.today || next.time !== cur.time) useNow.setState(next);
};
if (typeof window !== 'undefined') {
  setInterval(tick, 5000);
  document.addEventListener('visibilitychange', tick);
}
