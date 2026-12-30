import { Check, ChevronDown, Search, X, type LucideIcon } from 'lucide-react';
import { Select as RSelect, Switch as RSwitch, ToggleGroup, Tooltip as RTooltip } from 'radix-ui';
import { useId, type ComponentProps, type CSSProperties, type ReactNode } from 'react';
import { SIZE_LABEL } from '@/core/services/priority';
import type { Size } from '@/core/types';

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');
/** Passes a data colour to the .tone utility. */
export const tone = (color: string | null | undefined): CSSProperties => ({ '--c': color ?? '#56645F' }) as CSSProperties;
export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
export const MOD = isMac ? '⌘' : 'Ctrl';

type BtnProps = ComponentProps<'button'> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; size?: 'sm' | 'md' | 'lg'; icon?: LucideIcon };
export const Button = ({ variant = 'secondary', size = 'md', icon: Icon, className, children, ...rest }: BtnProps) => (
  <button type="button" className={cx('btn', `btn-${variant}`, size !== 'md' && `btn-${size}`, className)} {...rest}>
    {Icon && <Icon size={size === 'sm' ? 15 : 17} strokeWidth={2.1} aria-hidden />}
    {children}
  </button>
);

export const Tip = ({ label, keys, side = 'bottom', children }: { label: string; keys?: string; side?: 'top' | 'right' | 'bottom' | 'left'; children: ReactNode }) => (
  <RTooltip.Root>
    <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
    <RTooltip.Portal>
      <RTooltip.Content className="tip" side={side} sideOffset={7} collisionPadding={8}>{label}{keys && <kbd>{keys}</kbd>}</RTooltip.Content>
    </RTooltip.Portal>
  </RTooltip.Root>
);

type IconBtnProps = ComponentProps<'button'> & { icon: LucideIcon; label: string; keys?: string; small?: boolean; iconSize?: number; tipSide?: 'top' | 'right' | 'bottom' | 'left'; fill?: boolean };
export const IconButton = ({ icon: Icon, label, keys, small, iconSize, tipSide, fill, className, ...rest }: IconBtnProps) => (
  <Tip label={label} keys={keys} side={tipSide}>
    <button type="button" aria-label={label} className={cx('icon-btn', small && 'sm', className)} {...rest}>
      <Icon size={iconSize ?? (small ? 16 : 18)} strokeWidth={2} fill={fill ? 'currentColor' : 'none'} aria-hidden />
    </button>
  </Tip>
);

export const Field = ({ label, hint, error, children, className }: { label: string; hint?: ReactNode; error?: string | null; className?: string; children: (id: string, describedBy?: string) => ReactNode }) => {
  const id = useId();
  const note = error || hint ? `${id}-note` : undefined;
  return (
    <div className={cx('field', className)}>
      <label htmlFor={id}>{label}</label>
      {children(id, note)}
      {error ? <p id={note} className="field-error" role="alert">{error}</p> : hint && <p id={note} className="field-hint">{hint}</p>}
    </div>
  );
};
export const Input = ({ className, ...rest }: ComponentProps<'input'>) => <input className={cx('input', className)} autoComplete="off" {...rest} />;
export const Textarea = ({ className, ...rest }: ComponentProps<'textarea'>) => <textarea className={cx('input', className)} {...rest} />;

export const SearchField = ({ value, onChange, label, className, ...rest }: Omit<ComponentProps<'input'>, 'onChange' | 'value'> & { value: string; onChange: (v: string) => void; label: string }) => (
  <div className={cx('search', className)} role="search">
    <Search size={16} aria-hidden />
    <input className="input" type="search" aria-label={label} placeholder={label} value={value} onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Escape' && value) { e.stopPropagation(); onChange(''); } }} {...rest} />
    {value && <button type="button" className="icon-btn sm" aria-label="Clear search" onClick={() => onChange('')}><X size={14} aria-hidden /></button>}
  </div>
);

export const Checkbox = ({ checked, onChange, label, small, className, ...rest }: Omit<ComponentProps<'button'>, 'onChange'> & { checked: boolean; onChange: (v: boolean) => void; label: string; small?: boolean }) => (
  <button type="button" role="checkbox" aria-checked={checked} aria-label={label} className={cx('check', small && 'sm', className)}
    onClick={(e) => { e.stopPropagation(); onChange(!checked); }} {...rest}>
    <Check size={small ? 12 : 14} strokeWidth={3.4} aria-hidden />
  </button>
);

export const Toggle = ({ checked, onChange, label, id }: { checked: boolean; onChange: (v: boolean) => void; label?: string; id?: string }) => (
  <RSwitch.Root id={id} className="switch" checked={checked} onCheckedChange={onChange} aria-label={label}><RSwitch.Thumb /></RSwitch.Root>
);

export interface Option<T extends string> { value: T; label: string; icon?: LucideIcon; node?: ReactNode }
export function Segmented<T extends string>({ value, onChange, options, label, iconsOnly, fill }: { value: T; onChange: (v: T) => void; options: Option<T>[]; label: string; iconsOnly?: boolean; fill?: boolean }) {
  return (
    <ToggleGroup.Root type="single" className={cx('seg', iconsOnly && 'icons', fill && 'fill')} value={value} onValueChange={(v) => v && onChange(v as T)} aria-label={label}>
      {options.map(({ value: v, label: l, icon: Icon, node }) => (
        <ToggleGroup.Item key={v} value={v} aria-label={iconsOnly ? l : undefined} title={iconsOnly ? l : undefined}>
          {Icon && <Icon size={16} aria-hidden />}{node}{!iconsOnly && l}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}

const NONE = '__none__';
export function Select<T extends string>({ value, onChange, options, label, id, none, className }: { value: T | null; onChange: (v: T | null) => void; options: Option<T>[]; label?: string; id?: string; none?: string; className?: string }) {
  const item = (v: string, text: string, node?: ReactNode) => (
    <RSelect.Item key={v} value={v} className="menu-item">
      {node}<span className="truncate"><RSelect.ItemText>{text}</RSelect.ItemText></span>
      <RSelect.ItemIndicator><Check size={15} strokeWidth={2.6} /></RSelect.ItemIndicator>
    </RSelect.Item>
  );
  const current = options.find((o) => o.value === value);
  return (
    <RSelect.Root value={value ?? NONE} onValueChange={(v) => onChange(v === NONE ? null : (v as T))}>
      <RSelect.Trigger id={id} aria-label={label} className={cx('input input-btn', className)} data-placeholder={value === null ? '' : undefined}>
        {current?.node}<span className="truncate"><RSelect.Value placeholder={none ?? 'Choose'} /></span><ChevronDown size={15} aria-hidden />
      </RSelect.Trigger>
      <RSelect.Portal>
        <RSelect.Content className="menu" position="popper" sideOffset={5} collisionPadding={10} style={{ minWidth: 'var(--radix-select-trigger-width)', zIndex: 80 }}>
          <RSelect.Viewport>
            {none && item(NONE, none)}
            {options.map((o) => item(o.value, o.label, o.node))}
          </RSelect.Viewport>
        </RSelect.Content>
      </RSelect.Portal>
    </RSelect.Root>
  );
}

export const SizeGlyph = ({ size }: { size: Size | null }) => {
  const n = size ? { S: 1, M: 2, L: 3 }[size] : 0;
  return <span className="size" aria-hidden>{[1, 2, 3].map((i) => <i key={i} className={i <= n ? 'on' : ''} />)}</span>;
};
export const SizePicker = ({ value, onChange, label = 'Size', fill }: { value: Size; onChange: (s: Size) => void; label?: string; fill?: boolean }) => (
  <Segmented label={label} fill={fill} value={value} onChange={onChange} options={(['S', 'M', 'L'] as const).map((v) => ({ value: v, label: SIZE_LABEL[v], node: <SizeGlyph size={v} /> }))} />
);

export const Empty = ({ icon: Icon, title, children, action }: { icon?: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) => (
  <div className="empty">
    {Icon && <Icon size={30} strokeWidth={1.5} aria-hidden />}
    <h3>{title}</h3>
    {children && <p>{children}</p>}
    {action}
  </div>
);
export const Spinner = () => <div className="loading" role="status"><span className="spinner" /><span className="sr-only">Loading</span></div>;
