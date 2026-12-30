import { changedSample, removeSample } from '@/core/services/sample';
import { choose, toast } from '@/ui';

/** Clears out the example semester, asking only if some of it was changed. */
export async function removeExamples(): Promise<boolean> {
  const n = changedSample();
  const answer = n ? await choose({ title: 'Remove the examples?', body: `You’ve changed ${n === 1 ? 'one example' : `${n} examples`}. You can keep ${n === 1 ? 'it' : 'those'} as your own and remove the rest.`, alt: 'Remove all of them', action: n === 1 ? 'Keep the changed one' : 'Keep the changed ones' }) : 'yes';
  if (!answer) return false;
  return removeSample(answer === 'yes').then(() => { toast('Examples removed. The desk is yours.'); return true; }, () => false);
}
