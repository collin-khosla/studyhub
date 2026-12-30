import { ArrowDownWideNarrow, Clock, Hash, NotebookPen, PanelLeft, Pin, Plus, Shapes, Star, StickyNote } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { fmtAgo } from '@/core/dates';
import { create, purge, tagCounts } from '@/core/services/records';
import { search } from '@/core/services/search';
import { useNow } from '@/core/state/now';
import { setSession, useSession } from '@/core/state/session';
import { get, useCategories, useData, useNotes, useSubjectMap, useSubjects } from '@/core/store';
import type { ID, Note, Subject } from '@/core/types';
import { Button, cx, Dot, Empty, IconButton, Menu, SearchField } from '@/ui';
import { useSize } from '../calendar/model';
import { NoteEditor } from './NoteEditor';
import './notes.css';

const SMART = [['all', 'All notes', StickyNote], ['recent', 'Recently edited', Clock], ['pinned', 'Pinned', Pin], ['favorites', 'Favorites', Star]] as const;
const SORTS = { edited: 'Last edited', created: 'Newest first', title: 'Title' } as const;
const WEEK = 7 * 86_400_000;

const inScope = (n: Note, scope: string, liveSubjects: Set<ID>): boolean => {
  const i = scope.indexOf(':');
  const [kind, id] = i < 0 ? [scope, ''] : [scope.slice(0, i), scope.slice(i + 1)];
  if (kind === 'recent') return Date.now() - n.updatedAt < WEEK;
  if (kind === 'pinned') return n.pinned;
  if (kind === 'favorites') return n.favorite;
  if (kind === 'subject') return id === 'none' ? !n.subjectId || !liveSubjects.has(n.subjectId) : n.subjectId === id;
  if (kind === 'category') return n.categoryId === id;
  if (kind === 'tag') return n.tags.includes(id);
  return true;
};

/** Redrawn only when its own note changes, so saving one note doesn't redraw hundreds. */
const NoteRow = memo(function NoteRow({ n, subject, ago, open, on, select }: { n: Note; subject?: Subject; ago: string; open: boolean; on: boolean; select: (id: ID) => void }) {
  return (
    <li><button type="button" className={cx('note-row', on && 'on')} aria-current={open ? 'true' : undefined} onClick={() => select(n.id)}>
      <span className="note-row-top"><strong className="truncate">{n.title || 'Untitled note'}</strong>{n.pinned && <Pin size={13} fill="currentColor" aria-label="Pinned" />}{n.favorite && <Star size={13} fill="currentColor" aria-label="Favorite" className="fav" />}</span>
      <span className="excerpt">{n.text.slice(0, 400).trim().replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').slice(0, 140) || 'Nothing written yet'}</span>
      <span className="note-row-foot">{subject && <><Dot color={subject.color} /><span className="truncate">{subject.name}</span></>}<time>{ago}</time></span>
    </button></li>
  );
});

export default function NotesApp() {
  useNow(); // Keeps "5 min ago" honest.
  const notes = useNotes(), subjects = useSubjects(), categories = useCategories();
  const state = useData(), subjectMap = useSubjectMap();
  const { noteId, scope, sort, pane } = useSession((s) => s.notes);
  const [query, setQuery] = useState('');
  const [focusMode, setFocusMode] = useState(false);
  const [sideOpen, setSideOpen] = useState(false);
  const [host, size] = useSize<HTMLDivElement>();
  const three = size.width >= 1080;
  const one = size.width > 0 && size.width < 720;
  const live = useMemo(() => new Set(subjects.map((s) => s.id)), [subjects]);
  const tags = useMemo(() => tagCounts({ items: {}, resources: {}, notes: state.notes }), [state.notes]);

  const list = useMemo(() => {
    const found = query.trim() ? new Map(search(state, query, 500).filter((h) => h.table === 'notes').map((h) => [h.id, h.score])) : null;
    return notes.filter((n) => (found ? found.has(n.id) : inScope(n, scope, live))).sort((a, b) =>
      (found ? found.get(b.id)! - found.get(a.id)! : Number(b.pinned) - Number(a.pinned)) || (sort === 'title' ? (a.title || 'Untitled').localeCompare(b.title || 'Untitled', undefined, { numeric: true }) : sort === 'created' ? b.createdAt - a.createdAt : b.updatedAt - a.updatedAt));
  }, [notes, query, scope, sort, live, state]);
  const current = notes.find((n) => n.id === noteId) ?? null;

  /** Notes that were opened but never written in are discarded quietly. */
  const dropBlank = (next: ID | null) => {
    const n = get('notes', noteId);
    if (n && n.id !== next && n.rev === 1 && !n.title && !n.text && !n.itemIds.length && !n.resourceIds.length) void purge('notes', n.id);
  };
  const select = (id: ID) => { dropBlank(id); setSession('notes', { noteId: id, pane: 'note' }); };
  const latest = useRef(select);
  useEffect(() => { latest.current = select; });
  const [pick] = useState(() => (id: ID) => latest.current(id));
  const add = () => {
    const [kind, id] = scope.split(/:(.*)/s);
    const n = create('notes', { subjectId: kind === 'subject' && id !== 'none' ? id : null, categoryId: kind === 'category' ? id : null, tags: kind === 'tag' ? [id] : [], pinned: kind === 'pinned', favorite: kind === 'favorites' });
    setQuery('');
    select(n.id);
  };
  const row = (key: string, label: string, icon: ReactNode, count?: number) => (
    <li key={key} className={cx('side-row', scope === key && !query && 'on')} style={{ '--depth': 0 } as CSSProperties}>
      <button type="button" className="side-link" aria-current={scope === key ? 'page' : undefined} onClick={() => { setQuery(''); setSession('notes', { scope: key, pane: 'list' }); setSideOpen(false); }}>{icon}<span className="truncate">{label}</span>{!!count && <small>{count}</small>}</button>
    </li>
  );
  const labelOf = () => {
    if (query) return 'Search results';
    const [kind, id] = scope.split(/:(.*)/s);
    return (kind === 'subject' ? (id === 'none' ? 'No subject' : subjects.find((s) => s.id === id)?.name) : kind === 'category' ? categories.find((c) => c.id === id)?.name : kind === 'tag' ? `#${id}` : SMART.find(([k]) => k === scope)?.[1]) ?? 'All notes';
  };
  const zen = focusMode && !!current && !one;
  const showSide = (three && !zen) || (sideOpen && !zen);
  const showList = !zen && (!one || pane === 'list' || !current);
  const showNote = !one || (pane === 'note' && !!current);

  return (
    <div className={cx('notes', three && !zen && 'three', !three && !one && !zen && 'two')} ref={host}>
      {showSide && (
        <aside className={cx('side', !three && 'floating')} aria-label="Note folders">
          <ul>{SMART.map(([k, l, I]) => row(k, l, <I size={16} aria-hidden />))}</ul>
          <h2>Subjects</h2>
          <ul>{subjects.map((s) => row(`subject:${s.id}`, s.name, <Dot color={s.color} />, notes.filter((n) => n.subjectId === s.id).length))}{notes.some((n) => !live.has(n.subjectId ?? '')) && row('subject:none', 'No subject', <Dot color={null} />, notes.filter((n) => !live.has(n.subjectId ?? '')).length)}</ul>
          {!!categories.length && <><h2>Categories</h2><ul>{categories.map((c) => row(`category:${c.id}`, c.name, <Shapes size={15} aria-hidden />, notes.filter((n) => n.categoryId === c.id).length))}</ul></>}
          {!!tags.length && <><h2>Tags</h2><ul>{tags.map((t) => row(`tag:${t.tag}`, t.tag, <Hash size={15} aria-hidden />, t.count))}</ul></>}
        </aside>
      )}
      {!three && sideOpen && !zen && <button type="button" className="side-scrim" aria-label="Close folders" onClick={() => setSideOpen(false)} />}
      {showList && (
        <section className="note-list" aria-label="Notes">
          <header>
            <div>{!three && <IconButton icon={PanelLeft} label="Show folders" onClick={() => setSideOpen(true)} />}<h1>{one || three ? (scope === 'all' && !query ? 'MyNotes' : labelOf()) : labelOf()}</h1>
              <Menu items={(Object.keys(SORTS) as (keyof typeof SORTS)[]).map((s) => ({ label: SORTS[s], checked: s === sort, onSelect: () => setSession('notes', { sort: s }) }))}><IconButton icon={ArrowDownWideNarrow} label={`Sort: ${SORTS[sort]}`} /></Menu>
              <IconButton icon={Plus} label="New note" className="add-note" onClick={add} /></div>
            <SearchField label="Search notes" value={query} onChange={setQuery} />
          </header>
          {list.length ? <ul>{list.map((n) => (
            <NoteRow key={n.id} n={n} subject={subjectMap[n.subjectId ?? '']} ago={fmtAgo(n.updatedAt)} open={n.id === noteId} on={n.id === noteId && !one} select={pick} />
          ))}</ul> : <Empty icon={NotebookPen} title={query ? `No notes match “${query}”` : 'No notes here yet'} action={!query && <Button variant="primary" icon={Plus} onClick={add}>New note</Button>}>{query ? 'Search looks at titles, text, tags and subjects.' : 'Notes you write here save by themselves.'}</Empty>}
        </section>
      )}
      {showNote && (current ? <NoteEditor key={current.id} note={current} focusMode={zen} setFocusMode={one ? undefined : setFocusMode} onBack={one ? () => { dropBlank(null); setSession('notes', { pane: 'list' }); } : undefined} />
        : <div className="note-none"><Empty icon={NotebookPen} title={notes.length ? 'Choose a note to open' : 'Write your first note'} action={<Button variant="primary" icon={Plus} onClick={add}>New note</Button>}>{notes.length ? 'Or start a new one.' : 'Headings, lists, checklists and images all work. Everything saves as you type.'}</Empty></div>)}
    </div>
  );
}
