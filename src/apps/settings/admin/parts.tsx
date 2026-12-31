import { CircleCheck, CircleX, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { confirmAdmin, useAdmin } from '@/core/state/admin';
import { toast } from '@/ui';

export const Facts = ({ rows }: { rows: [string, ReactNode][] }) => <dl className="admin-facts">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v ?? <span className="muted">Not reported</span>}</dd></div>)}</dl>;

const STATE = { ok: [CircleCheck, 'Good'], warn: [TriangleAlert, 'Worth a look'], bad: [CircleX, 'Problem'] } as const;
export const Check = ({ state, name, children, action }: { state: keyof typeof STATE; name: string; children: ReactNode; action?: ReactNode }) => {
  const [Icon, word] = STATE[state];
  return <li className={`finding ${state}`}><Icon size={18} aria-hidden /><div><strong>{name}<span className="sr-only">: {word}</span></strong><p>{children}</p></div>{action}</li>;
};

/** Asks the server whether the session still counts. For anything that can't be undone. */
export const stillAdmin = async (): Promise<boolean> => {
  if (await confirmAdmin()) return true;
  toast(useAdmin.getState().phase === 'unlocked' ? 'Your sign-in couldn’t be confirmed, so nothing was changed. Check your connection.' : 'Your sign-in has ended, so nothing was changed.', { tone: 'error' });
  return false;
};
export const when = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
