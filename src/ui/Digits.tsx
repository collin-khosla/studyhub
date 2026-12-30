import { Fragment } from 'react';

/** A running clock: digits keep equal widths so nothing jitters, while the colon stays snug. */
export const Digits = ({ children }: { children: string }) => (
  <span className="tabular">{children.split(':').map((x, i) => <Fragment key={i}>{i > 0 && <span className="colon">:</span>}{x}</Fragment>)}</span>
);
