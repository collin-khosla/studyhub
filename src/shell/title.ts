import { clock, PHASE_LABEL, remaining, useTimer } from '@/core/state/focusTimer';

/** The tab's title: where you are, with the time left in front while the timer runs. */
let base = 'StudyHub';
export const drawTitle = () => {
  const t = useTimer.getState();
  const title = t.running ? `${clock(remaining(t))} ${PHASE_LABEL[t.phase]} · ${base}` : base;
  if (document.title !== title) document.title = title;
};
export const setTitle = (where: string | null) => { base = where ? `${where} · StudyHub` : 'StudyHub'; drawTitle(); };
