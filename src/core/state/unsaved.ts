import { useData, useStorage } from '../store';

/** Reasons the tab should not close without asking, such as an upload under way or a note that wouldn't save. */
const holds = new Set<symbol>();
export const holdOpen = () => { const key = Symbol('hold'); holds.add(key); return () => { holds.delete(key); }; };

/** Anything the person made themselves, as opposed to defaults and examples. */
export const hasOwnWork = () => {
  const s = useData.getState();
  return (['items', 'notes', 'resources', 'folders', 'sessions'] as const).some((t) => Object.values(s[t]).some((r) => r.deletedAt === null && !r.sample));
};
export const wouldLoseWork = () => {
  const { kind, pending } = useStorage.getState();
  return holds.size > 0 || pending > 1 || (kind === 'memory' && hasOwnWork());
};
