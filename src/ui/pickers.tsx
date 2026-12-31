import { Check, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { normalizeTag, PALETTE } from '@/core/schema';
import { tagCounts } from '@/core/services/records';
import { useData, useRecord, useSubjects, useTypes } from '@/core/store';
import { cx, Select, tone } from './controls';
import { TypeGlyph } from './typeIcons';

export const Dot = ({ color }: { color: string | null | undefined }) => <span className="dot tone" style={tone(color)} aria-hidden />;

export const SubjectChip = ({ id }: { id: string | null }) => {
  const s = useRecord('subjects', id);
  return s ? <span className="chip tone" style={tone(s.color)}><span className="truncate">{s.name}</span></span> : null;
};
export const SubjectSelect = ({ value, onChange, id, label }: { value: string | null; onChange: (v: string | null) => void; id?: string; label?: string }) => {
  const subjects = useSubjects();
  return <Select id={id} label={label} value={subjects.some((s) => s.id === value) ? value : null} onChange={onChange} none="No subject" options={subjects.map((s) => ({ value: s.id, label: s.name, node: <Dot color={s.color} /> }))} />;
};
export const TypeSelect = ({ value, onChange, id, label }: { value: string; onChange: (v: string) => void; id?: string; label?: string }) => {
  const types = useTypes();
  return <Select id={id} label={label} value={value} onChange={(v) => v && onChange(v)} options={types.map((t) => ({ value: t.id, label: t.name, node: <TypeGlyph type={t} /> }))} />;
};

export function TagInput({ value, onChange, id, label, placeholder = 'Add a tag' }: { value: string[]; onChange: (t: string[]) => void; id?: string; /** Needed when there is no visible field label. */ label?: string; placeholder?: string }) {
  const [text, setText] = useState('');
  const items = useData((s) => s.items), notes = useData((s) => s.notes), resources = useData((s) => s.resources);
  const known = useMemo(() => tagCounts({ items, notes, resources }).map((t) => t.tag), [items, notes, resources]);
  const listId = `${id ?? 'tags'}-known`;
  const add = (raw: string) => {
    const t = normalizeTag(raw);
    if (t && !value.includes(t)) onChange([...value, t]);
    setText('');
  };
  return (
    <div className="input tags-input" onClick={(e) => e.currentTarget.querySelector('input')?.focus()}>
      {value.map((t) => (
        <span key={t} className="chip">{t}<button type="button" aria-label={`Remove tag ${t}`} onClick={() => onChange(value.filter((x) => x !== t))}><X size={12} aria-hidden /></button></span>
      ))}
      <input id={id} aria-label={label} list={listId} value={text} placeholder={value.length ? '' : placeholder} autoComplete="off"
        onChange={(e) => (known.includes(e.target.value) && !('inputType' in e.nativeEvent && String(e.nativeEvent.inputType).startsWith('insertText')) ? add(e.target.value) : setText(e.target.value))}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ',') && text.trim()) { e.preventDefault(); add(text); }
          else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1));
        }} onBlur={() => text.trim() && add(text)} />
      <datalist id={listId}>{known.filter((k) => !value.includes(k)).map((k) => <option key={k} value={k} />)}</datalist>
    </div>
  );
}

export function ColorPicker({ value, onChange, label }: { value: string; onChange: (hex: string) => void; label: string }) {
  const custom = !PALETTE.some((p) => p.hex.toLowerCase() === value.toLowerCase());
  return (
    <div className="swatches">
      <div role="radiogroup" aria-label={label}>
      {PALETTE.map((p) => {
        const on = p.hex.toLowerCase() === value.toLowerCase();
        return (
          <button key={p.hex} type="button" role="radio" aria-checked={on} aria-label={p.name} title={p.name} className="swatch" style={{ '--swatch': p.hex } as React.CSSProperties} onClick={() => onChange(p.hex)}>
            {on && <Check size={15} strokeWidth={3} aria-hidden />}
          </button>
        );
      })}
      </div>
      <label className={cx('swatch custom', custom && 'on')} title="Custom color" style={{ '--swatch': value } as React.CSSProperties}>
        <input type="color" value={value} aria-label={`Custom color${custom ? ', selected' : ''}`} onChange={(e) => onChange(e.target.value)} />
      </label>
    </div>
  );
}
