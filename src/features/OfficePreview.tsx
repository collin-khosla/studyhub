import { Fragment, useEffect, useState } from 'react';
import { Spinner } from '@/ui';
import { readOffice, type Block, type OfficeText, type Run } from './office';

const Runs = ({ runs }: { runs: Run[] }) => runs.map((r, i) => {
  const text = r.italic ? <em>{r.text}</em> : r.text;
  return r.bold ? <strong key={i}>{text}</strong> : <Fragment key={i}>{text}</Fragment>;
});
function Piece({ b }: { b: Block }) {
  if (b.kind === 'heading') { const H = `h${b.level + 2}` as 'h3' | 'h4' | 'h5'; return <H><Runs runs={b.runs} /></H>; }
  if (b.kind === 'table') return <div className="office-table"><table><tbody>{b.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c.map((p, k) => <p key={k}><Runs runs={p} /></p>)}</td>)}</tr>)}</tbody></table></div>;
  return <p style={b.depth || b.marker ? { marginInlineStart: `${(b.depth ?? 0) * 1.4 + (b.marker ? 1.4 : 0)}em` } : undefined}>{b.marker && <span className="office-marker">{b.marker}</span>}<Runs runs={b.runs} /></p>;
}

/** The words of a Word or PowerPoint file. It says plainly that it is not the full document. */
export function OfficePreview({ blob, ext, onFail }: { blob: Blob; ext: string; onFail: () => void }) {
  const [text, setText] = useState<OfficeText | null>(null);
  useEffect(() => {
    let live = true;
    readOffice(blob, ext).then((t) => { if (!live) return; if (t.sections.some((s) => s.title || s.blocks.length)) setText(t); else onFail(); }, () => live && onFail());
    return () => { live = false; };
  }, [blob, ext, onFail]);
  if (!text) return <Spinner />;
  const slides = ext === 'pptx';
  return (
    <div className="office" tabIndex={0} role="region" aria-label="Text preview">
      <p className="office-note"><strong>Text only.</strong> Pictures, layout and exact formatting aren’t shown. Download the file to see it as it was made.</p>
      {text.sections.map((s, i) => slides
        ? <section key={i} className="office-slide"><small>Slide {i + 1}</small>{s.title && <h3>{s.title}</h3>}{s.blocks.map((b, j) => <Piece key={j} b={b} />)}{!s.title && !s.blocks.length && <p className="muted">No text on this slide.</p>}</section>
        : <article key={i}>{s.blocks.map((b, j) => <Piece key={j} b={b} />)}</article>)}
      {text.cut && <p className="muted">This file is very long, so the preview stops here. Download it to read the rest.</p>}
    </div>
  );
}
