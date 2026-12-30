import { EditorContent, useEditor } from '@tiptap/react';
import { ArrowLeft, CalendarDays, CheckCircle2, Copy, Download, Files, FolderOpen, History, Link2, Maximize2, Minimize2, MoreHorizontal, Paperclip, Pin, Printer, RotateCcw, Star, Trash2, TriangleAlert, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { fmtAgo } from '@/core/dates';
import { saveAs } from '@/core/services/files';
import { duplicateNote, restoreRevision, saveNote, update } from '@/core/services/records';
import { get, useCategories, useData } from '@/core/store';
import type { ID, Note, NoteRevision, RichDoc } from '@/core/types';
import { chooseFiles, FileGlyph, upload } from '@/features/files';
import { isTaskType, removeRecords } from '@/features/itemActions';
import { pickRecord } from '@/features/picker';
import { editItem, openArchive, openNote, openResource } from '@/shell/shellStore';
import { Button, Dialog, Dot, Empty, IconButton, Menu, MenuButton, Select, SubjectSelect, TagInput, toast } from '@/ui';
import { clearDraft, parkDraft, readDraft } from './draft';
import { extensions, Toolbar, type JSONContent } from './editor';
import { toMarkdown } from './markdown';

type Status = 'saved' | 'saving' | 'failed';

function HistoryDialog({ note, open, close, onRestore }: { note: Note; open: boolean; close: () => void; onRestore: (r: NoteRevision) => void }) {
  const all = useData((s) => s.revisions);
  const list = Object.values(all).filter((r) => r.noteId === note.id).sort((a, b) => b.createdAt - a.createdAt);
  const [id, setId] = useState<ID | null>(null);
  const current = list.find((r) => r.id === id) ?? list[0];
  const viewer = useEditor({ extensions, editable: false, editorProps: { attributes: { class: 'prose-editor' } }, content: (current?.content as JSONContent) ?? '' }, [current?.id]);
  return (
    <Dialog open={open} onClose={close} title="Version history" width={860} className="history"
      footer={current && <Button variant="primary" icon={RotateCcw} onClick={() => { onRestore(current); close(); }}>Restore this version</Button>}>
      {list.length ? (
        <div className="history-body">
          <ul>{list.map((r) => <li key={r.id}><button type="button" aria-current={r.id === current?.id} onClick={() => setId(r.id)}><strong>{fmtAgo(r.createdAt)}</strong><small>{new Date(r.createdAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}, {r.text.split(/\s+/).filter(Boolean).length} words</small></button></li>)}</ul>
          <div className="note-doc"><h2 className="note-title">{current?.title || 'Untitled note'}</h2><EditorContent editor={viewer} /></div>
        </div>
      ) : <div className="dialog-body"><Empty icon={History} title="No earlier versions yet">StudyHub keeps a copy every few minutes while you edit, up to 25 per note.</Empty></div>}
    </Dialog>
  );
}

export function NoteEditor({ note, onBack, focusMode, setFocusMode }: { note: Note; onBack?: () => void; focusMode: boolean; setFocusMode?: (v: boolean) => void }) {
  const [recovered] = useState(() => readDraft(note.id, note.updatedAt));
  const [title, setTitle] = useState(recovered?.title ?? note.title);
  const [status, setStatus] = useState<Status>('saved');
  const [history, setHistory] = useState(false);
  const categories = useCategories();
  const items = useData((s) => s.items), resources = useData((s) => s.resources), subjects = useData((s) => s.subjects), types = useData((s) => s.itemTypes);
  const titleRef = useRef(title);
  const dirty = useRef(!!recovered);
  const lastSaved = useRef<RichDoc | null>(note.content);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const attachRef = useRef<(files: File[], pos?: number) => void>(() => {});
  const saveRef = useRef<() => Promise<void>>(async () => {});
  const soon = useCallback(() => {
    dirty.current = true;
    setStatus('saving');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void saveRef.current(), 500);
  }, []);

  const editor = useEditor({
    extensions, content: ((recovered?.content ?? note.content) as JSONContent) ?? '', immediatelyRender: true, shouldRerenderOnTransaction: false,
    onUpdate: soon,
    editorProps: {
      attributes: { class: 'prose-editor', 'aria-label': 'Note text', role: 'textbox', 'aria-multiline': 'true' },
      handlePaste: (_v, e) => { const f = [...(e.clipboardData?.files ?? [])]; if (!f.length || e.clipboardData?.types.includes('text/html')) return false; attachRef.current(f); return true; },
      handleDrop: (v, e) => { const f = [...(e.dataTransfer?.files ?? [])]; if (!f.length) return false; e.preventDefault(); attachRef.current(f, v.posAtCoords({ left: e.clientX, top: e.clientY })?.pos); return true; },
      handleClick: (_v, _p, e) => { const a = (e.target as HTMLElement).closest('a'); if (a && (e.metaKey || e.ctrlKey)) { window.open(a.href, '_blank', 'noopener,noreferrer'); return true; } return false; },
    },
  });

  useEffect(() => {
    const id = note.id;
    const read = () => ({ title: titleRef.current.trim(), content: editor.getJSON() as RichDoc, text: editor.getText({ blockSeparator: '\n' }) });
    saveRef.current = async () => {
      clearTimeout(timer.current);
      if (!dirty.current || !get('notes', id)) return;
      const now = read();
      dirty.current = false;
      lastSaved.current = now.content;
      try {
        await saveNote(id, now);
        clearDraft(id);
        if (!dirty.current) setStatus('saved');
      } catch {
        // The words stay on screen and stay marked unsaved, so nothing typed is lost.
        dirty.current = true;
        parkDraft(id, { ...now, at: Date.now() });
        setStatus('failed');
      }
    };
    const leave = () => { if (dirty.current) { parkDraft(id, { ...read(), at: Date.now() }); void saveRef.current(); } };
    const hidden = () => { if (document.visibilityState === 'hidden') leave(); };
    window.addEventListener('pagehide', leave);
    document.addEventListener('visibilitychange', hidden);
    if (dirty.current) { void saveRef.current(); toast('Recovered changes from your last visit'); }
    return () => { window.removeEventListener('pagehide', leave); document.removeEventListener('visibilitychange', hidden); if (dirty.current) void saveRef.current(); };
  }, [editor, note.id]);

  // Picks up edits made elsewhere (another tab, a restored version) unless you are mid-sentence here.
  useEffect(() => {
    if (dirty.current || note.content === lastSaved.current) return;
    lastSaved.current = note.content;
    editor.commands.setContent((note.content as JSONContent) ?? '', { emitUpdate: false });
    titleRef.current = note.title;
    setTitle(note.title);
  }, [note.content, note.title, editor]);

  useEffect(() => { if (!note.title && !note.text) document.querySelector<HTMLElement>('.note-title')?.focus(); /* New notes start at the title. */ }, [note.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const embed = (ids: ID[], at?: number) => {
    const nodes = ids.map((id) => ({ type: 'resource', attrs: { id } }));
    if (at === undefined) editor.chain().focus().insertContent(nodes).run(); else editor.chain().focus().insertContentAt(at, nodes).run();
    const cur = get('notes', note.id);
    if (cur) void update('notes', note.id, { resourceIds: [...new Set([...cur.resourceIds, ...ids])] });
  };
  useEffect(() => {
    attachRef.current = async (files, pos) => { const r = await upload(files, { subjectId: get('notes', note.id)?.subjectId ?? null }); if (r.added.length) embed(r.added.map((x) => x.id), pos); };
  });

  const set = (patch: Partial<Note>) => void update('notes', note.id, patch);
  const linkedItems = note.itemIds.map((id) => items[id]).filter((i) => i?.deletedAt === null);
  const linkedFiles = note.resourceIds.map((id) => resources[id]).filter((r) => r?.deletedAt === null);
  const words = note.text.split(/\s+/).filter(Boolean).length;
  const linkItem = async () => { const id = await pickRecord('items', note.itemIds); const cur = get('notes', note.id); if (id && cur) set({ itemIds: [...cur.itemIds, id], ...(!cur.subjectId && { subjectId: items[id]?.subjectId ?? null }) }); };
  const linkFile = async () => { const id = await pickRecord('resources', note.resourceIds); const cur = get('notes', note.id); if (id && cur) set({ resourceIds: [...cur.resourceIds, id] }); };

  return (
    <article className="note">
      <header className="note-bar">
        {onBack && <IconButton icon={ArrowLeft} label="Back to notes" onClick={onBack} />}
        <span className="save-state" data-state={status} role="status">
          {status === 'saved' && <><CheckCircle2 size={14} aria-hidden />Saved</>}{status === 'saving' && 'Saving…'}
          {status === 'failed' && <><TriangleAlert size={14} aria-hidden />Not saved<Button size="sm" onClick={() => { setStatus('saving'); void saveRef.current(); }}>Try again</Button></>}
        </span>
        <span className="muted small word-count">{words} word{words === 1 ? '' : 's'}</span>
        <span className="grow" />
        <IconButton icon={Pin} label={note.pinned ? 'Unpin' : 'Pin to top'} aria-pressed={note.pinned} fill={note.pinned} onClick={() => set({ pinned: !note.pinned })} />
        <IconButton icon={Star} label={note.favorite ? 'Remove from favorites' : 'Add to favorites'} aria-pressed={note.favorite} fill={note.favorite} onClick={() => set({ favorite: !note.favorite })} />
        {setFocusMode && <IconButton icon={focusMode ? Minimize2 : Maximize2} label={focusMode ? 'Show note list' : 'Focus on writing'} aria-pressed={focusMode} onClick={() => setFocusMode(!focusMode)} />}
        <MenuButton icon={MoreHorizontal} label="Note options" items={[
          { label: 'Duplicate', icon: Copy, onSelect: async () => { await saveRef.current(); const n = duplicateNote(note.id); if (n) openNote(n.id); } },
          { label: 'Version history', icon: History, onSelect: async () => { await saveRef.current(); setHistory(true); } },
          { label: 'Show subject files', icon: FolderOpen, disabled: !note.subjectId, onSelect: () => openArchive(`subject:${note.subjectId}`) }, 'separator',
          { label: 'Download as Markdown', icon: Download, onSelect: () => saveAs(new Blob([toMarkdown(title, editor.getJSON() as RichDoc, (id) => resources[id]?.name ?? 'file')], { type: 'text/markdown' }), `${(title || 'Untitled note').replace(/[\\/:*?"<>|]/g, '-')}.md`) },
          { label: 'Print or save as PDF', icon: Printer, onSelect: () => setTimeout(() => window.print(), 50) }, 'separator',
          { label: 'Delete', icon: Trash2, danger: true, onSelect: async () => { await saveRef.current(); removeRecords([{ table: 'notes', id: note.id }], `“${note.title || 'Untitled note'}”`); onBack?.(); } },
        ]} />
      </header>
      <Toolbar editor={editor} onAttach={async () => { const files = await chooseFiles(); if (files.length) attachRef.current(files); }} />
      <div className="note-scroll">
        <div className="note-doc">
          <textarea className="note-title" rows={1} value={title} aria-label="Note title" placeholder="Untitled note" maxLength={300}
            onChange={(e) => { const v = e.target.value.replace(/\n/g, ' '); setTitle(v); titleRef.current = v; soon(); }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); editor.commands.focus('start'); } }} />
          <div className="note-props">
            <SubjectSelect label="Subject" value={note.subjectId} onChange={(subjectId) => set({ subjectId })} />
            <Select label="Category" value={note.categoryId} none="No category" onChange={(categoryId) => set({ categoryId })} options={categories.map((c) => ({ value: c.id, label: c.name }))} />
            <input className="input" aria-label="Topic" placeholder="Topic" defaultValue={note.topic} key={note.topic} onBlur={(e) => e.target.value.trim() !== note.topic && set({ topic: e.target.value.trim() })} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
            <TagInput id="note-tags" label="Tags" value={note.tags} onChange={(tags) => set({ tags })} placeholder="Add tags" />
          </div>
          <div className="note-links">
            {linkedItems.map((i) => <span key={i.id} className="linked"><button type="button" onClick={() => editItem({ id: i.id })}>{isTaskType(i.typeId) ? <Dot color={subjects[i.subjectId ?? '']?.color ?? types[i.typeId]?.color} /> : <CalendarDays size={14} aria-hidden />}<span className="truncate">{i.title}</span></button><button type="button" aria-label={`Unlink ${i.title}`} onClick={() => set({ itemIds: note.itemIds.filter((x) => x !== i.id) })}><X size={13} aria-hidden /></button></span>)}
            {linkedFiles.map((r) => <span key={r.id} className="linked"><button type="button" onClick={() => openResource(r.id)}><FileGlyph resource={r} /><span className="truncate">{r.name}</span></button><button type="button" aria-label={`Unlink ${r.name}`} onClick={() => set({ resourceIds: note.resourceIds.filter((x) => x !== r.id) })}><X size={13} aria-hidden /></button></span>)}
            <Menu align="start" items={[{ label: 'Assignment or event', icon: CalendarDays, onSelect: () => void linkItem() }, { label: 'Archive file or link', icon: Files, onSelect: () => void linkFile() }, { label: 'Upload a file', icon: Paperclip, onSelect: async () => { const r = await upload(await chooseFiles(), { subjectId: note.subjectId }); if (r.added.length) set({ resourceIds: [...note.resourceIds, ...r.added.map((x) => x.id)] }); } }]}>
              <Button size="sm" variant="ghost" icon={Link2}>Link something</Button>
            </Menu>
          </div>
          <EditorContent editor={editor} />
        </div>
      </div>
      <HistoryDialog note={note} open={history} close={() => setHistory(false)} onRestore={(r) => { void restoreRevision(note.id, r); toast('Earlier version restored'); }} />
    </article>
  );
}
