import { closestCenter, DndContext, type DragEndEvent } from '@dnd-kit/core';
import { horizontalListSortingStrategy, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Columns2, LayoutGrid, PinOff } from 'lucide-react';
import { setPref, usePrefs, type AppId } from '@/core/preferences';
import { AppIcon, ContextMenu, cx, Mark, Tip, useSortSensors } from '@/ui';
import { APPS } from './apps';
import { goHome, openApp, setOverlay, useShell } from './shellStore';

export const DOCK_ICON = { small: 34, medium: 40, large: 48 } as const;
const useDockApps = (): AppId[] => {
  const { appOrder, pinned } = usePrefs((p) => p.workspace);
  const panes = useShell((s) => s.panes);
  return appOrder.filter((a) => pinned.includes(a) || panes.includes(a));
};
export const moveApp = (from: AppId, to: AppId) => {
  const order = usePrefs.getState().workspace.appOrder.filter((a) => a !== from);
  const old = usePrefs.getState().workspace.appOrder;
  const at = order.indexOf(to) + (old.indexOf(from) < old.indexOf(to) ? 1 : 0);
  setPref('workspace', { appOrder: [...order.slice(0, at), from, ...order.slice(at)] });
};
export const togglePin = (id: AppId) => {
  const { pinned } = usePrefs.getState().workspace;
  setPref('workspace', { pinned: pinned.includes(id) ? pinned.filter((a) => a !== id) : [...pinned, id] });
};

function DockItem({ id }: { id: AppId }) {
  const app = APPS[id];
  const { dock, dockSize, dockLabels, pinned } = usePrefs((p) => p.workspace);
  const panes = useShell((s) => s.panes);
  const s = useSortable({ id });
  const locked = app.status === 'experimental';
  const at = panes.indexOf(id);
  const button = (
    <button type="button" className="dock-btn" onClick={() => openApp(id)} aria-current={at === 0 ? 'page' : undefined} aria-label={locked ? `${app.name}, coming soon` : app.name} {...s.listeners}>
      <AppIcon id={id} size={DOCK_ICON[dockSize]} muted={locked} />
      {dockLabels && <span className="dock-label">{app.name}</span>}
    </button>
  );
  return (
    <li ref={s.setNodeRef} className={cx('dock-item', at === 0 && 'active', at === 1 && 'second', s.isDragging && 'dragging')} style={{ transform: CSS.Translate.toString(s.transform), transition: s.transition }}>
      <ContextMenu items={[
        { label: 'Open', onSelect: () => openApp(id) },
        !locked && at < 0 && { label: 'Open beside', icon: Columns2, onSelect: () => openApp(id, true) },
        'separator',
        { label: pinned.includes(id) ? 'Remove from dock' : 'Keep in dock', icon: PinOff, onSelect: () => togglePin(id) },
      ]}>
        <span>{dockLabels ? button : <Tip label={locked ? `${app.name} (coming soon)` : app.name} keys={app.key && `G ${app.key.toUpperCase()}`} side={dock === 'left' ? 'right' : dock === 'right' ? 'left' : 'top'}>{button}</Tip>}</span>
      </ContextMenu>
    </li>
  );
}

export function Dock() {
  const ids = useDockApps();
  const dock = usePrefs((p) => p.workspace.dock);
  const sensors = useSortSensors();
  const onDragEnd = ({ active, over }: DragEndEvent) => { if (over && active.id !== over.id) moveApp(active.id as AppId, over.id as AppId); };
  const side = dock === 'left' ? 'right' : dock === 'right' ? 'left' : 'top';
  return (
    <nav className="dock" aria-label="Apps">
      <Tip label="Home" side={side}><button type="button" className="dock-home" aria-label="StudyHub home" onClick={() => goHome()}><Mark size={30} /></button></Tip>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={ids} strategy={dock === 'bottom' ? horizontalListSortingStrategy : verticalListSortingStrategy}>
          <ul>{ids.map((id) => <DockItem key={id} id={id} />)}</ul>
        </SortableContext>
      </DndContext>
      <Tip label="All apps" side={side}><button type="button" className="dock-all" aria-label="All apps" onClick={() => setOverlay('launcher')}><LayoutGrid size={20} aria-hidden /></button></Tip>
    </nav>
  );
}

/** Phones get a thumb-reachable bar with the first four pinned apps instead of a dock. */
export function TabBar() {
  const { appOrder, pinned } = usePrefs((p) => p.workspace);
  const current = useShell((s) => s.panes[s.focused] ?? s.panes[0]);
  const ids = appOrder.filter((a) => pinned.includes(a) && a !== 'exam').slice(0, 4);
  return (
    <nav className="tabbar" aria-label="Apps">
      {ids.map((id) => (
        <button key={id} type="button" aria-current={current === id ? 'page' : undefined} onClick={() => openApp(id)}><AppIcon id={id} size={30} /><span>{APPS[id].name.replace('Course ', '')}</span></button>
      ))}
      <button type="button" onClick={() => setOverlay('launcher')}><span className="tabbar-more"><LayoutGrid size={20} aria-hidden /></span><span>All apps</span></button>
    </nav>
  );
}
