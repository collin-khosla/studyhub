import { ArrowLeftRight, X } from 'lucide-react';
import { Component, Suspense, useEffect, useRef, type ErrorInfo, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { usePrefs, type AppId } from '@/core/preferences';
import { noteError } from '@/core/state/errors';
import { saveAll } from '@/core/store';
import { Button, cx, IconButton, Spinner, tone, appColor } from '@/ui';
import { APPS, preloadApps } from './apps';
import { Dock, TabBar } from './Dock';
import { closePane, swapPanes, useShell } from './shellStore';
import { setTitle } from './title';
import { TopBar } from './TopBar';

/** Contains a crash to the app it happened in. Data is saved separately, so nothing is lost. */
class AppBoundary extends Component<{ name: string; children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error(`${this.props.name} crashed`, error, info.componentStack); noteError('app', error); }
  render() {
    if (!this.state.error) return this.props.children;
    // Part of the app failed to download, usually because a new version was published or the connection dropped.
    if (/module|import|chunk/i.test(this.state.error.message)) return <div className="empty" role="alert"><h3>{this.props.name} couldn’t be loaded</h3><p>Check your connection, then reload. Your work is saved in this browser.</p><Button variant="primary" onClick={() => void saveAll().then(() => location.reload())}>Reload</Button></div>;
    return <div className="empty" role="alert"><h3>{this.props.name} ran into a problem</h3><p>Your work is saved. Reopening the app usually fixes this.</p><Button variant="primary" onClick={() => this.setState({ error: null })}>Reopen {this.props.name}</Button></div>;
  }
}

function Pane({ id, index, split }: { id: AppId; index: number; split: boolean }) {
  const app = APPS[id];
  const View = app.component;
  const focused = useShell((s) => s.focused === index);
  return (
    <section className={cx('sheet tone', split && focused && 'focused')} style={tone(appColor(id))} aria-label={app.name} onPointerDownCapture={() => !focused && useShell.setState({ focused: index })} onFocusCapture={() => !focused && useShell.setState({ focused: index })}>
      {split && <div className="pane-bar"><span>{app.name}</span><IconButton small icon={ArrowLeftRight} label="Swap sides" onClick={swapPanes} /><IconButton small icon={X} label={`Close ${app.name}`} onClick={() => closePane(index)} /></div>}
      <div className="app-host" key={id}>
        <AppBoundary name={app.name}><Suspense fallback={<Spinner />}>{View && <View />}</Suspense></AppBoundary>
      </div>
    </section>
  );
}

function Divider({ host }: { host: React.RefObject<HTMLElement | null> }) {
  const split = useShell((s) => s.split);
  const set = (v: number) => useShell.setState({ split: Math.min(0.72, Math.max(0.28, v)) });
  const drag = (e: PointerEvent) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const r = host.current!.getBoundingClientRect();
    set((e.clientX - r.left) / r.width);
  };
  const key = (e: KeyboardEvent) => { const d = { ArrowLeft: -0.03, ArrowRight: 0.03 }[e.key]; if (d) { e.preventDefault(); set(split + d); } };
  return <div className="divider" role="separator" aria-orientation="vertical" aria-label="Resize panes" aria-valuenow={Math.round(split * 100)} aria-valuemin={28} aria-valuemax={72} tabIndex={0} onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)} onPointerMove={drag} onKeyDown={key} onDoubleClick={() => set(0.5)} />;
}

export function Workspace() {
  const panes = useShell((s) => s.panes);
  const split = useShell((s) => s.split);
  const entering = useShell((s) => s.entering);
  const { dock, dockSize, dockLabels } = usePrefs((p) => p.workspace);
  const animation = usePrefs((p) => p.entrance.animation);
  const focused = useShell((s) => s.focused);
  const here = APPS[panes[focused] ?? panes[0]].name;
  useEffect(() => { setTitle(here); }, [here]);
  useEffect(() => { const t = setTimeout(preloadApps, 1500); return () => clearTimeout(t); }, []);
  const host = useRef<HTMLElement>(null);
  const two = panes.length === 2;
  return (
    <div className="ws" data-dock={dock} data-dock-size={dockSize} data-labels={dockLabels || undefined} data-enter={entering ? animation : undefined}>
      <a className="skip" href="#stage" onClick={(e) => { e.preventDefault(); host.current?.focus(); }}>Skip to content</a>
      <Dock />
      <TopBar />
      <main id="stage" ref={host} tabIndex={-1} className={cx('stage', two && 'split')} style={two ? { gridTemplateColumns: `minmax(0, ${split}fr) 12px minmax(0, ${1 - split}fr)` } : undefined}>
        <Pane id={panes[0]} index={0} split={two} />
        {two && <><Divider host={host} /><Pane id={panes[1]} index={1} split /></>}
      </main>
      <TabBar />
    </div>
  );
}
