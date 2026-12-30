import { Check, ChevronRight, X, type LucideIcon } from 'lucide-react';
import { ContextMenu as RContext, Dialog as RDialog, DropdownMenu as RMenu, Popover as RPopover } from 'radix-ui';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { create } from 'zustand';
import { newId } from '@/core/id';
import { Button, cx, Field, IconButton, Input } from './controls';

/* ── Dialog ──────────────────────────────── */
interface DialogProps {
  open: boolean; onClose: () => void; title: ReactNode; description?: ReactNode; children?: ReactNode; footer?: ReactNode; width?: number; headExtra?: ReactNode; className?: string;
  hideTitle?: boolean; onOpenAutoFocus?: (e: Event) => void;
}
export const Dialog = ({ open, onClose, title, description, children, footer, width = 480, headExtra, className, hideTitle, onOpenAutoFocus }: DialogProps) => (
  <RDialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
    <RDialog.Portal>
      <RDialog.Overlay className="overlay" />
      <div className="dialog-wrap">
        <RDialog.Content className={cx('dialog', className)} style={{ '--w': `${width}px` } as CSSProperties} onOpenAutoFocus={onOpenAutoFocus} {...(!description && { 'aria-describedby': undefined })}>
          {hideTitle ? <RDialog.Title className="sr-only">{title}</RDialog.Title> : (
            <header className="dialog-head">
              <div>
                <RDialog.Title>{title}</RDialog.Title>
                {description && <RDialog.Description className="dialog-desc">{description}</RDialog.Description>}
              </div>
              {headExtra}
              <RDialog.Close asChild><button type="button" className="icon-btn" aria-label="Close"><X size={18} aria-hidden /></button></RDialog.Close>
            </header>
          )}
          {children}
          {footer && <footer className="dialog-foot">{footer}</footer>}
        </RDialog.Content>
      </div>
    </RDialog.Portal>
  </RDialog.Root>
);

/* ── confirm() ───────────────────────────── */
interface ConfirmOptions { title: string; body?: ReactNode; action: string; danger?: boolean; cancel?: string; /** Extra choice between cancel and the main action. */ alt?: string; /** Requires typing this word first. */ typeToConfirm?: string }
type Answer = 'yes' | 'alt' | null;
const useConfirm = create<{ current: (ConfirmOptions & { resolve: (a: Answer) => void }) | null }>()(() => ({ current: null }));
export const choose = (o: ConfirmOptions) => new Promise<Answer>((resolve) => useConfirm.setState({ current: { ...o, resolve } }));
export const confirm = (o: ConfirmOptions) => choose(o).then((a) => a === 'yes');
export function ConfirmHost() {
  const current = useConfirm((s) => s.current);
  const [shown, setShown] = useState(current);
  const [typed, setTyped] = useState('');
  // Keeps the text in place while the dialog animates out.
  if (current && current !== shown) { setShown(current); setTyped(''); }
  const answer = (a: Answer) => { current?.resolve(a); useConfirm.setState({ current: null }); };
  if (!shown) return null;
  const word = shown.typeToConfirm;
  return (
    <Dialog open={!!current} onClose={() => answer(null)} title={shown.title} width={430} description={shown.body}
      footer={<>
        <Button variant="ghost" onClick={() => answer(null)}>{shown.cancel ?? 'Cancel'}</Button>
        {shown.alt && <Button onClick={() => answer('alt')}>{shown.alt}</Button>}
        <Button variant={shown.danger ? 'danger' : 'primary'} disabled={!!word && typed.trim().toLowerCase() !== word.toLowerCase()} onClick={() => answer('yes')}>{shown.action}</Button>
      </>}>
      {word && <div className="dialog-body"><Field label={`Type “${word}” to confirm`}>{(id) => <Input id={id} value={typed} onChange={(e) => setTyped(e.target.value)} />}</Field></div>}
    </Dialog>
  );
}

/* ── toast() ─────────────────────────────── */
interface Toast { id: string; text: string; tone: 'info' | 'error'; action?: { label: string; run: () => void } }
const useToasts = create<{ list: Toast[] }>()(() => ({ list: [] }));
const dismiss = (id: string) => useToasts.setState((s) => ({ list: s.list.filter((t) => t.id !== id) }));
export const toast = (text: string, o: { tone?: Toast['tone']; action?: Toast['action'] } = {}) =>
  useToasts.setState((s) => ({ list: [...s.list.filter((t) => t.text !== text).slice(-2), { id: newId(), text, tone: o.tone ?? 'info', action: o.action }] }));
function ToastRow({ t }: { t: Toast }) {
  const [hold, setHold] = useState(false);
  useEffect(() => {
    if (hold) return;
    const timer = setTimeout(() => dismiss(t.id), t.tone === 'error' ? 9000 : t.action ? 7000 : 3500);
    return () => clearTimeout(timer);
  }, [hold, t]);
  return (
    <div className="toast" data-tone={t.tone} onMouseEnter={() => setHold(true)} onMouseLeave={() => setHold(false)} onFocus={() => setHold(true)} onBlur={() => setHold(false)}>
      <span>{t.text}</span>
      {t.action && <button type="button" onClick={() => { t.action!.run(); dismiss(t.id); }}>{t.action.label}</button>}
      <button type="button" className="x" aria-label="Dismiss" onClick={() => dismiss(t.id)}><X size={15} aria-hidden /></button>
    </div>
  );
}
export const ToastHost = () => {
  const list = useToasts((s) => s.list);
  return <div className="toasts" role="status" aria-live="polite">{list.map((t) => <ToastRow key={t.id} t={t} />)}</div>;
};

/* ── Menus and popovers ──────────────────── */
export type MenuEntry =
  | { label: string; icon?: LucideIcon; node?: ReactNode; onSelect?: () => void; danger?: boolean; disabled?: boolean; keys?: string; checked?: boolean; sub?: MenuEntry[] }
  | 'separator' | { heading: string } | false | null | undefined;

function entries(items: MenuEntry[], M: typeof RMenu | typeof RContext): ReactNode {
  return items.map((it, i) => {
    if (!it) return null;
    if (it === 'separator') return <M.Separator key={i} className="menu-sep" />;
    if ('heading' in it) return <M.Label key={i} className="menu-label">{it.heading}</M.Label>;
    const inner = <>{it.icon && <it.icon size={16} aria-hidden />}{it.node}<span className="truncate">{it.label}</span></>;
    if (it.sub)
      return (
        <M.Sub key={i}>
          <M.SubTrigger className="menu-item" disabled={it.disabled}>{inner}<ChevronRight size={15} aria-hidden /></M.SubTrigger>
          <M.Portal><M.SubContent className="menu" sideOffset={4} collisionPadding={8}>{entries(it.sub, M)}</M.SubContent></M.Portal>
        </M.Sub>
      );
    if (it.checked !== undefined)
      return (
        <M.CheckboxItem key={i} className="menu-item" checked={it.checked} disabled={it.disabled} onSelect={it.onSelect}>
          {inner}<M.ItemIndicator><Check size={15} strokeWidth={2.6} aria-hidden /></M.ItemIndicator>
        </M.CheckboxItem>
      );
    return <M.Item key={i} className={cx('menu-item', it.danger && 'danger')} disabled={it.disabled} onSelect={it.onSelect}>{inner}{it.keys && <kbd>{it.keys}</kbd>}</M.Item>;
  });
}
export const Menu = ({ items, children, align = 'end', side }: { items: MenuEntry[]; children: ReactNode; align?: 'start' | 'center' | 'end'; side?: 'top' | 'right' | 'bottom' | 'left' }) => (
  <RMenu.Root>
    <RMenu.Trigger asChild>{children}</RMenu.Trigger>
    <RMenu.Portal><RMenu.Content className="menu" align={align} side={side} sideOffset={6} collisionPadding={10}>{entries(items, RMenu)}</RMenu.Content></RMenu.Portal>
  </RMenu.Root>
);
/** An icon button that opens a menu. */
export const MenuButton = ({ icon, label, items, small, align }: { icon: LucideIcon; label: string; items: MenuEntry[]; small?: boolean; align?: 'start' | 'end' }) => (
  <RMenu.Root>
    <RMenu.Trigger asChild><IconButton icon={icon} label={label} small={small} /></RMenu.Trigger>
    <RMenu.Portal><RMenu.Content className="menu" align={align ?? 'end'} sideOffset={6} collisionPadding={10}>{entries(items, RMenu)}</RMenu.Content></RMenu.Portal>
  </RMenu.Root>
);
export const ContextMenu = ({ items, children }: { items: MenuEntry[]; children: ReactNode }) => (
  <RContext.Root>
    <RContext.Trigger asChild>{children}</RContext.Trigger>
    <RContext.Portal><RContext.Content className="menu" collisionPadding={10}>{entries(items, RContext)}</RContext.Content></RContext.Portal>
  </RContext.Root>
);
export const Popover = ({ trigger, children, open, onOpenChange, align = 'start', className, label, side }: { trigger: ReactNode; children: ReactNode; open?: boolean; onOpenChange?: (o: boolean) => void; align?: 'start' | 'center' | 'end'; side?: 'top' | 'right' | 'bottom' | 'left'; className?: string; label: string }) => (
  <RPopover.Root open={open} onOpenChange={onOpenChange}>
    <RPopover.Trigger asChild>{trigger}</RPopover.Trigger>
    <RPopover.Portal><RPopover.Content className={cx('pop', className)} aria-label={label} align={align} side={side} sideOffset={6} collisionPadding={10}>{children}</RPopover.Content></RPopover.Portal>
  </RPopover.Root>
);
