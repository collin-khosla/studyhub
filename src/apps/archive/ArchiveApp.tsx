import { ArrowDownWideNarrow, ChevronRight, Clock, CloudUpload, FileUp, FolderInput, FolderPlus, Folders, Grid2x2, Inbox, Library, Link2, List, MoreHorizontal, PanelLeft, Pencil, Star, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type MouseEvent } from 'react';
import { fmtShort, toISO } from '@/core/dates';
import { safeUrl } from '@/core/schema';
import { addLink, download, extOf, fmtBytes, KIND_LABEL, kindOf, openExternal, type FileKind } from '@/core/services/files';
import { createSaved, descendants, folderPath, moveFolder, update } from '@/core/services/records';
import { search } from '@/core/services/search';
import { setSession, useSession } from '@/core/state/session';
import { commit, get, useData, useFolders, useResources, useSubjectMap, useSubjects } from '@/core/store';
import type { Folder, FolderKind, ID, Op, Resource } from '@/core/types';
import { chooseFiles, FileGlyph, upload, useUploads } from '@/features/files';
import { newNote, removeRecords } from '@/features/itemActions';
import { openResource } from '@/shell/shellStore';
import { Button, choose, ContextMenu, cx, Dialog, Dot, Empty, Field, IconButton, Input, Menu, MenuButton, SearchField, Segmented, Select, SubjectSelect, toast, tone, type MenuEntry } from '@/ui';
import { useSize } from '../calendar/model';
import './archive.css';

/** A scope is where you are: all, unsorted, favorites, recent, links, subject:<id> or folder:<id>. */
const SMART = [['all', 'All resources', Library], ['recent', 'Recent', Clock], ['favorites', 'Favorites', Star], ['links', 'Links', Link2], ['unsorted', 'Unsorted', Inbox]] as const;
const SORTS = { newest: 'Newest first', name: 'Name', size: 'Largest first', type: 'File type' } as const;
const FOLDER_KIND: Record<FolderKind, string> = { folder: 'Folder', course: 'Course', unit: 'Unit', topic: 'Topic' };
const go = (scope: string) => setSession('archive', { scope });

const filingFor = (scope: string): { subjectId: ID | null; folderId: ID | null } => {
  const [kind, id] = scope.split(':');
  if (kind === 'subject') return { subjectId: id, folderId: null };
  if (kind === 'folder') return { subjectId: get('folders', id)?.subjectId ?? null, folderId: id };
  return { subjectId: null, folderId: null };
};

function FolderDialog({ state, close }: { state: { folder?: Folder; parentId: ID | null; subjectId: ID | null }; close: () => void }) {
  const [name, setName] = useState(state.folder?.name ?? '');
  const [kind, setKind] = useState<FolderKind>(state.folder?.kind ?? 'folder');
  const [subjectId, setSubject] = useState(state.subjectId);
  const save = async () => {
    if (!name.trim()) return;
    if (state.folder) {
      if (!(await update('folders', state.folder.id, { name: name.trim(), kind }).then(() => true, () => false))) return;
      if (subjectId !== state.folder.subjectId) moveFolder(state.folder.id, null, subjectId);
    } else if (!(await createSaved('folders', { name: name.trim(), kind, parentId: state.parentId, subjectId }))) return;
    close();
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div className="dialog-body item-form"><div className="stack">
        <Field label="Name">{(id) => <Input id={id} autoFocus value={name} maxLength={120} placeholder="e.g. Unit 3: Enzymes" onChange={(e) => setName(e.target.value)} />}</Field>
        <div className="field"><span className="field-label">What is it?</span><Segmented fill label="Folder kind" value={kind} onChange={setKind} options={(Object.keys(FOLDER_KIND) as FolderKind[]).map((v) => ({ value: v, label: FOLDER_KIND[v] }))} /></div>
        {!state.parentId && <Field label="Subject">{(id) => <SubjectSelect id={id} value={subjectId} onChange={setSubject} />}</Field>}
      </div></div>
      <footer className="dialog-foot"><Button variant="ghost" onClick={close}>Cancel</Button><Button variant="primary" type="submit" disabled={!name.trim()}>{state.folder ? 'Save' : 'Create folder'}</Button></footer>
    </form>
  );
}

function LinkDialog({ scope, close }: { scope: string; close: () => void }) {
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [subjectId, setSubject] = useState(filingFor(scope).subjectId);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    if (!safeUrl(url)) return setError('That isn’t a web address. Try something like example.com/page.');
    const f = filingFor(scope);
    const r = await addLink(url, name, { subjectId, folderId: subjectId === f.subjectId ? f.folderId : null });
    if (!r) return;
    close();
    toast(`Added ${r.name}`, { action: { label: 'View', run: () => openResource(r.id) } });
  };
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div className="dialog-body"><div className="stack">
        <Field label="Web address" error={error}>{(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!error} autoFocus type="url" value={url} placeholder="https://" onChange={(e) => { setUrl(e.target.value); setError(null); }} />}</Field>
        <Field label="Name" hint="Leave empty to use the site’s address.">{(id, d) => <Input id={id} aria-describedby={d} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <Field label="Subject">{(id) => <SubjectSelect id={id} value={subjectId} onChange={setSubject} />}</Field>
      </div></div>
      <footer className="dialog-foot"><Button variant="ghost" onClick={close}>Cancel</Button><Button variant="primary" type="submit" disabled={!url.trim()}>Add link</Button></footer>
    </form>
  );
}

const isLoose = (r: Resource, subjects: Record<ID, unknown>, folders: Record<ID, Folder>) => !subjects[r.subjectId ?? ''] && folders[r.folderId ?? '']?.deletedAt !== null;
const DRAG = 'application/x-studyhub';
const dragData = (e: DragEvent, table: 'resources' | 'folders', id: ID) => { e.dataTransfer.setData(DRAG, JSON.stringify({ table, id })); e.dataTransfer.effectAllowed = 'move'; };
const fileInto = (r: Resource, subjectId: ID | null, folderId: ID | null) => {
  if (r.subjectId === subjectId && r.folderId === folderId) return;
  const before = { subjectId: r.subjectId, folderId: r.folderId };
  void update('resources', r.id, { subjectId, folderId });
  const where = (folderId ? get('folders', folderId)?.name : get('subjects', subjectId)?.name) ?? 'Unsorted';
  toast(`Moved to ${where}`, { action: { label: 'Undo', run: () => void update('resources', r.id, before) } });
};

/** Makes any folder or subject a place to drop resources, folders, or files from the desktop. */
function useDrop(subjectId: ID | null, folderId: ID | null) {
  const [over, setOver] = useState(false);
  return {
    over,
    props: {
      onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.some((t) => t === DRAG || t === 'Files')) { e.preventDefault(); e.stopPropagation(); setOver(true); } },
      onDragLeave: () => setOver(false),
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        const raw = e.dataTransfer.getData(DRAG);
        if (!raw) return void upload([...e.dataTransfer.files], { subjectId, folderId });
        const { table, id } = JSON.parse(raw) as { table: 'resources' | 'folders'; id: ID };
        const r = table === 'resources' ? get('resources', id) : undefined;
        if (r) fileInto(r, subjectId, folderId);
        else if (table === 'folders' && id !== folderId && !moveFolder(id, folderId, subjectId)) toast('A folder can’t go inside itself.', { tone: 'error' });
      },
    },
  };
}

/** Subjects and folders share the binder-divider silhouette, tinted with the subject's color. */
function FolderTile({ name, detail, color, tab, onOpen, menu, drop, draggable, onDragStart }: { name: string; detail: string; color: string | undefined; tab?: string; onOpen: () => void; menu?: MenuEntry[]; drop: [ID | null, ID | null]; draggable?: boolean; onDragStart?: (e: DragEvent) => void }) {
  const { over, props } = useDrop(...drop);
  const tile = (
    <div className={cx('folder tone', over && 'over')} style={tone(color)} draggable={draggable} onDragStart={onDragStart} {...props}>
      <button type="button" onClick={onOpen}><span className="folder-tab" aria-hidden>{tab}</span><span className="folder-face"><strong>{name}</strong><small>{detail}</small></span></button>
      {menu && <MenuButton small icon={MoreHorizontal} label={`Options for ${name}`} items={menu} />}
    </div>
  );
  return menu ? <ContextMenu items={menu}>{tile}</ContextMenu> : tile;
}

function SideRow({ scope, active, label, icon, count, depth = 0, drop, expand }: { scope: string; active: string; label: string; icon: React.ReactNode; count?: number; depth?: number; drop?: [ID | null, ID | null]; expand?: { open: boolean; flip: () => void } }) {
  const { over, props } = useDrop(...(drop ?? [null, null]));
  return (
    <li className={cx('side-row', scope === active && 'on', over && drop && 'over')} style={{ '--depth': depth } as CSSProperties} {...(drop ? props : {})}>
      {expand ? <button type="button" className="twist" aria-label={`${expand.open ? 'Collapse' : 'Expand'} ${label}`} aria-expanded={expand.open} onClick={expand.flip}><ChevronRight size={14} aria-hidden /></button> : null}
      <button type="button" className="side-link" aria-current={scope === active ? 'page' : undefined} onClick={() => go(scope)}>{icon}<span className="truncate">{label}</span>{!!count && <small>{count}</small>}</button>
    </li>
  );
}

export default function ArchiveApp() {
  const resources = useResources(), folders = useFolders(), subjects = useSubjects();
  const folderMap = useData((s) => s.folders);
  const subjectMap = useSubjectMap();
  const state = useData();
  const { scope: rawScope, view, sort, kind } = useSession((s) => s.archive);
  const [query, setQuery] = useState('');
  const [folderDialog, setFolderDialog] = useState<Parameters<typeof FolderDialog>[0]['state'] | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [dropping, setDropping] = useState(false);
  const progress = useUploads();
  const [expanded, setExpanded] = useState<string[]>([]);
  const [selected, setSelected] = useState<ID[]>([]);
  const [sideOpen, setSideOpen] = useState(false);
  const depth = useRef(0);
  const [host, size] = useSize<HTMLDivElement>();
  const wide = size.width >= 820;

  // A deleted subject or folder sends you back to everything instead of an empty screen.
  const [scopeKind, scopeId] = rawScope.split(':');
  const valid = scopeKind === 'subject' ? subjects.some((s) => s.id === scopeId) : scopeKind === 'folder' ? folders.some((f) => f.id === scopeId) : true;
  const scope = valid ? rawScope : 'all';
  const filing = useMemo(() => filingFor(scope), [scope]);
  const folder = scope.startsWith('folder:') ? folderMap[scopeId] : undefined;
  const subject = subjects.find((s) => s.id === filing.subjectId);
  const color = (id: ID | null) => subjectMap[id ?? '']?.color;
  /** The folder's parent, unless that was deleted. Then the folder moves up rather than disappearing. */
  const parentOf = (f: Folder) => (f.parentId && folderMap[f.parentId]?.deletedAt === null ? f.parentId : null);
  const browsing = view === 'folders' && !query && !kind;
  const topLevel = scope === 'all' && browsing;

  useEffect(() => { setSelected([]); }, [scope, view, query]);

  const inScope = useMemo(() => {
    if (scope === 'favorites') return resources.filter((r) => r.favorite);
    if (scope === 'links') return resources.filter((r) => r.kind === 'link');
    if (scope === 'unsorted') return resources.filter((r) => isLoose(r, subjectMap, folderMap));
    if (scope === 'recent') return [...resources].sort((a, b) => b.createdAt - a.createdAt).slice(0, 30);
    const live = (id: ID | null) => (id && folders.some((f) => f.id === id) ? id : null);
    // Folder view shows one level, like a real drawer. Grid and list show everything underneath.
    if (folder) { const inside = browsing ? [folder.id] : descendants(folders, folder.id); return resources.filter((r) => r.folderId && inside.includes(r.folderId)); }
    if (subject) return resources.filter((r) => r.subjectId === subject.id && (!browsing || !live(r.folderId)));
    return resources;
  }, [resources, scope, folders, folderMap, subjectMap, folder, subject, browsing]);

  const found = useMemo(() => (query.trim() ? new Set(search(state, query, 500).filter((h) => h.table === 'resources').map((h) => h.id)) : null), [state, query]);
  const list = useMemo(() => {
    const rows = inScope.filter((r) => (!found || found.has(r.id)) && (!kind || kindOf(r) === kind));
    if (scope === 'recent') return rows;
    return [...rows].sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name, undefined, { numeric: true }) : sort === 'size' ? b.size - a.size : sort === 'type' ? kindOf(a).localeCompare(kindOf(b)) || a.name.localeCompare(b.name) : b.createdAt - a.createdAt));
  }, [inScope, found, kind, sort, scope]);
  const kinds = useMemo(() => [...new Set(resources.map(kindOf))].sort(), [resources]);
  const childFolders = browsing && (folder || subject) ? folders.filter((f) => (folder ? f.parentId === folder.id : f.subjectId === subject!.id && !parentOf(f))).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })) : [];
  const looseFolders = topLevel ? folders.filter((f) => !parentOf(f) && !subjectMap[f.subjectId ?? '']) : [];

  const receive = useCallback(async (files: File[]) => {
    if (files.length) await upload(files, filing);
  }, [filing]);
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, [contenteditable], [role=dialog]')) return;
      const files = [...(e.clipboardData?.files ?? [])];
      if (files.length && host.current?.isConnected) { e.preventDefault(); void receive(files); }
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [receive, host]);

  const removeFolder = async (f: Folder) => {
    const ids = descendants(folders, f.id);
    const inside = resources.filter((r) => r.folderId && ids.includes(r.folderId));
    if (!inside.length && ids.length === 1) return removeRecords([{ table: 'folders', id: f.id }], `“${f.name}”`);
    const answer = await choose({ title: `Delete “${f.name}”?`, body: `It holds ${inside.length} resource${inside.length === 1 ? '' : 's'}${ids.length > 1 ? ` and ${ids.length - 1} more folder${ids.length > 2 ? 's' : ''}` : ''}. You can keep the files in ${get('subjects', f.subjectId)?.name ?? 'Unsorted'}, or delete everything.`, action: 'Delete everything', danger: true, alt: 'Keep the files' });
    if (!answer) return;
    const targets = [...ids.map((id) => ({ table: 'folders' as const, id })), ...(answer === 'yes' ? inside.map((r) => ({ table: 'resources' as const, id: r.id })) : [])];
    if (answer === 'alt') await commit(inside.map((r) => ({ op: 'put', table: 'resources', value: { ...r, folderId: null, updatedAt: Date.now(), rev: r.rev + 1 } }) as Op));
    removeRecords(targets, `“${f.name}”`);
  };
  const moveMenu = (move: (s: ID | null, f: ID | null) => void, except?: ID): MenuEntry[] => [
    { label: 'Unsorted', icon: Inbox, onSelect: () => move(null, null) }, 'separator',
    ...subjects.map((s): MenuEntry => {
      const inside = folders.filter((f) => f.subjectId === s.id && f.id !== except);
      return inside.length ? { label: s.name, node: <Dot color={s.color} />, sub: [{ label: `Top of ${s.name}`, onSelect: () => move(s.id, null) }, ...inside.map((f) => ({ label: folderPath(folderMap, f.id).map((x) => x.name).join(' / '), onSelect: () => move(s.id, f.id) }))] } : { label: s.name, node: <Dot color={s.color} />, onSelect: () => move(s.id, null) };
    }),
  ];
  const folderMenu = (f: Folder): MenuEntry[] => [
    { label: 'Rename or change', icon: Pencil, onSelect: () => setFolderDialog({ folder: f, parentId: f.parentId, subjectId: f.subjectId }) },
    { label: 'Move to', icon: FolderInput, sub: moveMenu((s, p) => { if (!moveFolder(f.id, p, s)) toast('A folder can’t go inside itself.', { tone: 'error' }); }, f.id) },
    'separator', { label: 'Delete', icon: Trash2, danger: true, onSelect: () => void removeFolder(f) },
  ];
  const resourceMenu = (r: Resource): MenuEntry[] => [
    { label: 'Open', onSelect: () => openResource(r.id) },
    r.kind === 'link' ? { label: 'Open link in new tab', onSelect: () => openExternal(r.url) } : { label: 'Download', onSelect: () => void download(r).then((ok) => !ok && toast('This file’s contents are missing from this browser.', { tone: 'error' })) },
    { label: r.favorite ? 'Remove from favorites' : 'Add to favorites', icon: Star, onSelect: () => void update('resources', r.id, { favorite: !r.favorite }) },
    { label: 'New note about this', icon: Pencil, onSelect: () => newNote({ title: r.name, subjectId: r.subjectId, resourceIds: [r.id] }, true) },
    { label: 'Move to', icon: FolderInput, sub: moveMenu((s, f) => fileInto(r, s, f)) },
    'separator', { label: 'Delete', icon: Trash2, danger: true, onSelect: () => removeRecords([{ table: 'resources', id: r.id }], `“${r.name}”`) },
  ];
  const pick = (r: Resource) => (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || selected.length) setSelected((s) => (s.includes(r.id) ? s.filter((x) => x !== r.id) : [...s, r.id]));
    else openResource(r.id);
  };
  const facts = (r: Resource) => [r.kind === 'link' ? 'Link' : (extOf(r.fileName).toUpperCase() || KIND_LABEL[kindOf(r)]), r.size ? fmtBytes(r.size) : null].filter(Boolean).join(' · ');
  const day = (ms: number) => fmtShort(toISO(new Date(ms)));
  const count = (f: Folder) => { const ids = descendants(folders, f.id); return resources.filter((r) => r.folderId && ids.includes(r.folderId)).length; };
  const plural = (n: number) => (n === 1 ? '1 item' : `${n} items`);

  const tree = (parentId: ID | null, subjectId: ID | null, level: number): React.ReactNode => folders.filter((f) => f.subjectId === subjectId && (parentId ? f.parentId === parentId : !f.parentId || !folders.some((x) => x.id === f.parentId))).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })).map((f) => {
    const kids = folders.some((x) => x.parentId === f.id);
    const isOpen = expanded.includes(f.id);
    return [<SideRow key={f.id} scope={`folder:${f.id}`} active={scope} label={f.name} icon={<Folders size={15} aria-hidden />} count={count(f)} depth={level} drop={[subjectId, f.id]} expand={kids ? { open: isOpen, flip: () => setExpanded(isOpen ? expanded.filter((x) => x !== f.id) : [...expanded, f.id]) } : undefined} />, kids && isOpen && tree(f.id, subjectId, level + 1)];
  });
  const title = folder?.name ?? subject?.name ?? SMART.find(([k]) => k === scope)?.[1] ?? 'All resources';
  const side = wide || sideOpen;

  return (
    <div className={cx('arc', wide && 'wide')} ref={host}
      onDragEnter={(e) => { if (e.dataTransfer.types.includes('Files')) { depth.current++; setDropping(true); } }}
      onDragLeave={(e) => { if (e.dataTransfer.types.includes('Files') && --depth.current <= 0) { depth.current = 0; setDropping(false); } }}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
      onDropCapture={() => { depth.current = 0; setDropping(false); }}
      onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); void receive([...e.dataTransfer.files]); } }}>
      {side && (
        <aside className={cx('side', !wide && 'floating')} aria-label="Archive places" onClick={() => setSideOpen(false)}>
          <ul>{SMART.map(([k, label, Icon]) => <SideRow key={k} scope={k} active={scope} label={label} icon={<Icon size={16} aria-hidden />} count={k === 'unsorted' ? resources.filter((r) => isLoose(r, subjectMap, folderMap)).length : undefined} drop={k === 'unsorted' ? [null, null] : undefined} />)}</ul>
          <h2>Subjects</h2>
          <ul>{subjects.map((s) => {
            const kids = folders.some((f) => f.subjectId === s.id);
            const isOpen = expanded.includes(s.id) || filing.subjectId === s.id;
            return [<SideRow key={s.id} scope={`subject:${s.id}`} active={scope} label={s.name} icon={<Dot color={s.color} />} count={resources.filter((r) => r.subjectId === s.id).length} drop={[s.id, null]} expand={kids ? { open: isOpen, flip: () => setExpanded(isOpen ? expanded.filter((x) => x !== s.id) : [...expanded, s.id]) } : undefined} />, kids && isOpen && tree(null, s.id, 1)];
          })}</ul>
        </aside>
      )}
      {!wide && sideOpen && <button type="button" className="side-scrim" aria-label="Close places" onClick={() => setSideOpen(false)} />}
      <div className="arc-main">
        <header className="app-head">
          {!wide && <IconButton icon={PanelLeft} label="Show places" onClick={() => setSideOpen(true)} />}
          <div className="arc-title">
            {(folder || subject) && <nav aria-label="Breadcrumb" className="crumbs"><button type="button" onClick={() => go('all')}>Course Archive</button>{folder && subject && <><ChevronRight size={13} aria-hidden /><button type="button" onClick={() => go(`subject:${subject.id}`)}>{subject.name}</button></>}{folder && folderPath(folderMap, folder.parentId).map((f) => <span key={f.id}><ChevronRight size={13} aria-hidden /><button type="button" onClick={() => go(`folder:${f.id}`)}>{f.name}</button></span>)}</nav>}
            <h1>{scope === 'all' ? 'Course Archive' : title}</h1>
          </div>
          <SearchField label={scope === 'all' ? 'Search the archive' : `Search ${title}`} value={query} onChange={setQuery} />
          <Button icon={FolderPlus} className="hide-narrow" onClick={() => setFolderDialog({ parentId: filing.folderId, subjectId: filing.subjectId })}>Folder</Button>
          <Button icon={Link2} className="hide-narrow" onClick={() => setLinkOpen(true)}>Link</Button>
          <Menu items={[{ label: 'Upload files', icon: FileUp, onSelect: async () => receive(await chooseFiles()) }, { label: 'Add a link', icon: Link2, onSelect: () => setLinkOpen(true) }, { label: 'New folder', icon: FolderPlus, onSelect: () => setFolderDialog({ parentId: filing.folderId, subjectId: filing.subjectId }) }]}><IconButton icon={MoreHorizontal} label="Add to archive" className="show-narrow" /></Menu>
          <Button variant="primary" icon={FileUp} onClick={async () => receive(await chooseFiles())}>Upload</Button>
        </header>
        <div className="arc-tools">
          {selected.length ? (
            <div className="bulk"><strong>{selected.length} selected</strong>
              <Menu align="start" items={moveMenu((s, f) => { const before = selected.flatMap((id) => get('resources', id) ?? []); const put = (to?: { subjectId: ID | null; folderId: ID | null }) => commit(before.flatMap((b) => { const r = get('resources', b.id); return r ? [{ op: 'put', table: 'resources', value: { ...r, subjectId: to ? to.subjectId : b.subjectId, folderId: to ? to.folderId : b.folderId, updatedAt: Date.now(), rev: r.rev + 1 } } as Op] : []; })); void put({ subjectId: s, folderId: f }).then(() => toast(`Moved ${plural(before.length)}`, { action: { label: 'Undo', run: () => void put() } }), () => {}); setSelected([]); })}><Button size="sm" icon={FolderInput}>Move to</Button></Menu>
              <Button size="sm" icon={Trash2} onClick={() => { removeRecords(selected.map((id) => ({ table: 'resources', id })), plural(selected.length)); setSelected([]); }}>Delete</Button>
              <Button size="sm" variant="ghost" onClick={() => setSelected([])}>Cancel</Button></div>
          ) : (
            <><Select className="kind-select" label="File type" value={kind} none="All types" onChange={(k) => setSession('archive', { kind: k })} options={kinds.map((k) => ({ value: k, label: KIND_LABEL[k as FileKind] }))} />
              {scope !== 'recent' && <Menu align="start" items={(Object.keys(SORTS) as (keyof typeof SORTS)[]).map((s) => ({ label: SORTS[s], checked: s === sort, onSelect: () => setSession('archive', { sort: s }) }))}><Button variant="ghost" size="sm" icon={ArrowDownWideNarrow}>{SORTS[sort]}</Button></Menu>}</>
          )}
          <span className="grow" />
          <Segmented iconsOnly label="Layout" value={view} onChange={(v) => setSession('archive', { view: v })} options={[{ value: 'folders', label: 'Folders', icon: Folders }, { value: 'grid', label: 'Grid', icon: Grid2x2 }, { value: 'list', label: 'List', icon: List }]} />
        </div>
        <div className="arc-scroll">
          {topLevel && <div className="folders">
            {subjects.map((s) => <FolderTile key={s.id} name={s.name} color={s.color} detail={plural(resources.filter((r) => r.subjectId === s.id).length)} onOpen={() => go(`subject:${s.id}`)} drop={[s.id, null]} />)}
            {looseFolders.map((f) => <FolderTile key={f.id} name={f.name} color={undefined} tab={FOLDER_KIND[f.kind]} detail={plural(count(f))} onOpen={() => go(`folder:${f.id}`)} menu={folderMenu(f)} drop={[null, f.id]} draggable onDragStart={(e) => dragData(e, 'folders', f.id)} />)}
          </div>}
          {!!childFolders.length && <div className="folders">{childFolders.map((f) => <FolderTile key={f.id} name={f.name} color={color(f.subjectId)} tab={FOLDER_KIND[f.kind]} detail={plural(count(f))} onOpen={() => go(`folder:${f.id}`)} menu={folderMenu(f)} drop={[f.subjectId, f.id]} draggable onDragStart={(e) => dragData(e, 'folders', f.id)} />)}</div>}
          {topLevel && !!list.length && <h2 className="arc-sub">Recently added</h2>}
          {list.length > 0 && (view === 'list' ? (
            <div className="arc-table" role="table" aria-label={title}>
              <div role="row" className="arc-tr head"><span role="columnheader">Name</span><span role="columnheader">Subject</span><span role="columnheader">Type</span><span role="columnheader">Size</span><span role="columnheader">Added</span><span role="columnheader"><span className="sr-only">Options</span></span></div>
              {list.map((r) => (
                <ContextMenu key={r.id} items={resourceMenu(r)}><div role="row" className={cx('arc-tr', selected.includes(r.id) && 'picked')} draggable onDragStart={(e) => dragData(e, 'resources', r.id)}>
                  <span role="cell"><button type="button" onClick={pick(r)}><FileGlyph resource={r} /><span className="truncate"><strong>{r.name}</strong>{r.tags.length > 0 && <small>{r.tags.map((t) => `#${t}`).join(' ')}</small>}</span>{r.favorite && <Star size={13} fill="currentColor" aria-label="Favorite" />}</button></span>
                  <span role="cell" className="truncate">{subjectMap[r.subjectId ?? '']?.name ?? '–'}</span><span role="cell">{KIND_LABEL[kindOf(r)]}</span><span role="cell">{r.size ? fmtBytes(r.size) : '–'}</span><span role="cell">{day(r.createdAt)}</span>
                  <span role="cell"><MenuButton small icon={MoreHorizontal} label={`Options for ${r.name}`} items={resourceMenu(r)} /></span>
                </div></ContextMenu>
              ))}
            </div>
          ) : (
            <ul className="arc-grid">{(topLevel ? list.slice(0, 12) : list).map((r) => (
              <ContextMenu key={r.id} items={resourceMenu(r)}><li className={cx('card', selected.includes(r.id) && 'picked')} draggable onDragStart={(e) => dragData(e, 'resources', r.id)}>
                <button type="button" onClick={pick(r)}><span className="card-art"><FileGlyph resource={r} large />{r.favorite && <Star size={15} fill="currentColor" aria-label="Favorite" />}</span><span className="card-text"><strong>{r.name}</strong><small>{facts(r)}</small></span></button>
                <MenuButton small icon={MoreHorizontal} label={`Options for ${r.name}`} items={resourceMenu(r)} />
              </li></ContextMenu>
            ))}</ul>
          ))}
          {!list.length && !childFolders.length && (query || kind ? <Empty icon={Library} title="No resources match" action={<Button onClick={() => { setQuery(''); setSession('archive', { kind: null }); }}>Clear search and filters</Button>}>Try a shorter word, or look in all resources.</Empty>
            : scope === 'favorites' ? <Empty icon={Star} title="No favorites yet">Star the resources you open most and they’ll wait for you here.</Empty>
            : scope === 'unsorted' ? <Empty icon={Inbox} title="Everything is filed">Files without a subject land here until you sort them.</Empty> : null)}
          {scope !== 'favorites' && scope !== 'recent' && !query && !kind && (
            <button type="button" className={cx('dropzone', !list.length && !childFolders.length && 'tall')} onClick={async () => receive(await chooseFiles())}>
              <CloudUpload size={22} strokeWidth={1.7} aria-hidden /><span><strong>{progress.total ? `Adding ${Math.min(progress.done + 1, progress.total)} of ${progress.total}…` : 'Drop files here, or browse'}</strong><small>PDFs, slides, images, documents and more, up to 250 MB each. They stay in this browser.</small></span>
            </button>
          )}
        </div>
      </div>
      {dropping && <div className="drop-veil" aria-hidden><div><CloudUpload size={40} strokeWidth={1.5} /><strong>Drop to add to {filing.folderId ? folder?.name : subject?.name ?? 'Course Archive'}</strong></div></div>}
      <Dialog open={!!folderDialog} onClose={() => setFolderDialog(null)} title={folderDialog?.folder ? 'Edit folder' : folderDialog?.parentId ? `New folder in ${get('folders', folderDialog.parentId)?.name}` : 'New folder'}>{folderDialog && <FolderDialog state={folderDialog} close={() => setFolderDialog(null)} />}</Dialog>
      <Dialog open={linkOpen} onClose={() => setLinkOpen(false)} title="Add a link">{linkOpen && <LinkDialog scope={scope} close={() => setLinkOpen(false)} />}</Dialog>
    </div>
  );
}
