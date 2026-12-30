import { useState, type KeyboardEvent } from 'react';
import { cx } from '@/ui';

export interface Column { key: string; label: string; full: string; value: number; detail?: string[]; now?: boolean }
const COUNTS = [2, 4, 6, 8, 10, 12, 16, 20, 30, 40, 60, 80, 100, 160, 200, 400], MINUTES = [60, 120, 180, 240, 360, 480, 600, 960, 1200, 2400, 4800];
/** The first round number with headroom, so the label on the tallest column never leaves the plot. */
const ceiling = (v: number, steps: number[]) => steps.find((n) => v <= n * 0.9) ?? Math.ceil(v / 1000) * 1200;

/** Single-series columns: hairline grid, thin marks, and a tooltip on hover or focus. */
export function Columns({ data, format, unit, label, minutes }: { data: Column[]; format: (n: number) => string; unit: [one: string, many: string]; label: string; minutes?: boolean }) {
  const [active, setActive] = useState<number | null>(null);
  // One tab stop per chart. Arrow keys move along the columns.
  const [stop, setStop] = useState(0);
  const at = Math.min(stop, data.length - 1);
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: data.length - 1 }[e.key];
    if (to === undefined || !data[to]) return;
    e.preventDefault();
    (e.currentTarget.querySelectorAll('.col')[to] as HTMLElement).focus();
  };
  const max = ceiling(Math.max(...data.map((d) => d.value)), minutes ? MINUTES : COUNTS);
  const say = (n: number) => `${format(n)} ${unit[n === 1 ? 0 : 1]}`.trim();
  const best = data.reduce((b, d, i) => (d.value > data[b].value ? i : b), 0);
  const every = Math.ceil(data.length / 8);
  const a = active === null ? null : data[active];
  return (
    <div className="cols" role="group" aria-label={label} onPointerLeave={() => setActive(null)}>
      <div className="cols-grid" aria-hidden>{[max, max / 2, 0].map((t) => <span key={t}><i>{format(t)}</i></span>)}</div>
      <div className="cols-plot" onKeyDown={onKeyDown}>
        {data.map((d, i) => (
          <div key={d.key} role="img" tabIndex={i === at ? 0 : -1} className={cx('col', active === i && 'on')} aria-label={`${d.full}: ${say(d.value)}${d.detail?.length ? `. ${d.detail.join(', ')}` : ''}`} onPointerEnter={() => setActive(i)} onFocus={() => { setStop(i); setActive(i); }} onBlur={() => setActive(null)}>
            {active === null && i === best && d.value > 0 && <b style={{ bottom: `${(d.value / max) * 100}%` }}>{format(d.value)}</b>}
            <span style={{ height: `${(d.value / max) * 100}%` }} />
          </div>
        ))}
        {a && <div className="col-tip" style={{ left: `clamp(80px, ${((active! + 0.5) / data.length) * 100}%, calc(100% - 80px))` }} aria-hidden><strong>{say(a.value)}</strong><span>{a.full}</span>{a.detail?.slice(0, 4).map((x, i) => <small key={i}>{x}</small>)}{(a.detail?.length ?? 0) > 4 && <small>and {a.detail!.length - 4} more</small>}</div>}
      </div>
      <div className="cols-axis" aria-hidden>{data.map((d, i) => <span key={d.key} className={cx(d.now && 'now')}>{i % every === 0 || d.now ? d.label : ''}</span>)}</div>
    </div>
  );
}
