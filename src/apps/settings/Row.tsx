import { useId, type ReactNode } from 'react';
import { Toggle } from '@/ui';

export const Group = ({ title, about, children }: { title?: string; about?: ReactNode; children: ReactNode }) => (
  <section className="set-group">{title && <h3>{title}</h3>}{about && <p className="set-about">{about}</p>}<div className="set-rows">{children}</div></section>
);
export const Row = ({ label, hint, children, stack }: { label: string; hint?: ReactNode; children: ReactNode; stack?: boolean }) => (
  <div className={stack ? 'set-row stacked' : 'set-row'}><div className="set-label"><span>{label}</span>{hint && <small>{hint}</small>}</div><div className="set-control">{children}</div></div>
);
export function Switch({ label, hint, checked, onChange, disabled }: { label: string; hint?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return <div className="set-row"><label className="set-label" htmlFor={id}><span>{label}</span>{hint && <small>{hint}</small>}</label><div className="set-control">{disabled ? <span className="muted small">Not available</span> : <Toggle id={id} checked={checked} onChange={onChange} />}</div></div>;
}
