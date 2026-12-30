import { Copy, Download, ExternalLink, FileQuestion, MoreHorizontal, NotebookPen, Star, Trash2 } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { fmt, toISO } from '@/core/dates';
import { safeUrl } from '@/core/schema';
import { download, extOf, fmtBytes, isPdf, KIND_LABEL, kindOf, openExternal } from '@/core/services/files';
import { update } from '@/core/services/records';
import { useCategories, useData, useFolders, useItems, useNotes, useRecord } from '@/core/store';
import type { ID, Resource } from '@/core/types';
import { closePreview, editItem, openNote, useShell } from '@/shell/shellStore';
import { Button, Dialog, Empty, Field, IconButton, Input, MenuButton, Select, Spinner, SubjectSelect, TagInput, Textarea, toast } from '@/ui';
import { FileGlyph, useBlobUrl } from './files';
import { newNote, removeRecords } from './itemActions';
import { canReadOffice } from './office';

const OfficePreview = lazy(() => import('./OfficePreview').then((m) => ({ default: m.OfficePreview })));

const TEXT_LIMIT = 400_000;
function TextPreview({ blob }: { blob: Blob }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => { let live = true; void blob.slice(0, TEXT_LIMIT).text().then((t) => live && setText(t)); return () => { live = false; }; }, [blob]);
  // Always shown as plain text, so an uploaded web page can never run here.
  return text === null ? <Spinner /> : <pre className="text-preview" tabIndex={0}>{text}{blob.size > TEXT_LIMIT ? '\n\n… Download the file to see the rest.' : ''}</pre>;
}

/** iPhones and iPads claim to show PDFs inside a page, but only draw the first one, cut off at the side. */
const PDF_FRAMES = navigator.pdfViewerEnabled !== false && !(navigator.vendor.startsWith('Apple') && navigator.maxTouchPoints > 1);
/** The file is checked and its type is fixed first. A web page renamed to .pdf would otherwise open as a page, with access to everything here. */
function PdfView({ blob, name, onFail }: { blob: Blob; name: string; onFail: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    let made: string | null = null;
    void isPdf(blob).then((ok) => { if (!live) return; if (!ok) return onFail(); made = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' })); setUrl(made); }, onFail);
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [blob, onFail]);
  if (!PDF_FRAMES) return <div className="link-view"><p>This browser can’t show a whole PDF inside another page.</p>{url && <a className="btn btn-primary" href={url} target="_blank" rel="noreferrer">Open the PDF in a new tab</a>}</div>;
  return url ? <iframe className="pdf-view" src={url} title={name} /> : <Spinner />;
}

function Viewer({ r }: { r: Resource }) {
  const { url, blob, status } = useBlobUrl(r);
  const [failed, setFailed] = useState(false);
  const fail = useCallback(() => setFailed(true), []);
  const kind = kindOf(r), ext = extOf(r.fileName);
  if (r.kind === 'link') return <div className="link-view"><FileGlyph resource={r} large /><p>{r.url}</p><Button variant="primary" icon={ExternalLink} onClick={() => openExternal(r.url)}>Open link</Button><p className="muted">Opens in a new tab. Links need an internet connection.</p></div>;
  if (status === 'loading') return <Spinner />;
  if (status === 'missing') return <Empty icon={FileQuestion} title="This file is missing">The entry is here, but its contents aren’t in this browser. Restore them from a backup, or upload the file again.</Empty>;
  if (!failed) {
    if (kind === 'image') return <img className="image-view" src={url!} alt={r.description || r.name} onError={fail} />;
    if (kind === 'pdf') return <PdfView blob={blob!} name={r.name} onFail={fail} />;
    if (canReadOffice(ext)) return <Suspense fallback={<Spinner />}><OfficePreview blob={blob!} ext={ext} onFail={fail} /></Suspense>;
    if (kind === 'audio') return <audio controls src={url!} aria-label={r.name} onError={() => setFailed(true)} />;
    if (kind === 'video') return <video controls src={url!} aria-label={r.name} onError={() => setFailed(true)} />;
    if (kind === 'text' || ext === 'csv') return <TextPreview blob={blob!} />;
  }
  return <div className="link-view"><FileGlyph resource={{ ...r, thumb: null }} large /><p>{!failed ? `StudyHub can’t preview ${ext ? `${ext.toUpperCase()} files` : 'this kind of file'}. The file itself is stored safely.` : kind === 'pdf' ? 'This file is named as a PDF, but its contents aren’t one, so it wasn’t opened here.' : 'This file couldn’t be previewed. It may be damaged, protected with a password, or in a format this browser can’t show.'}</p><Button variant="primary" icon={Download} onClick={() => void download(r)}>Download to open</Button></div>;
}

/** Text that saves when you leave the field, so typing doesn't write on every key. */
function Saved({ value, onSave, multiline, id, ...rest }: { value: string; onSave: (v: string) => void; multiline?: boolean; id: string; placeholder?: string; required?: boolean }) {
  const [text, setText] = useState(value);
  const [last, setLast] = useState(value);
  if (value !== last) { setLast(value); setText(value); }
  const save = () => { const v = text.trim(); if (rest.required && !v) setText(value); else if (v !== value) onSave(v); };
  const common = { id, value: text, onBlur: save, placeholder: rest.placeholder };
  return multiline ? <Textarea {...common} rows={3} onChange={(e) => setText(e.target.value)} /> : <Input {...common} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} />;
}

function Info({ r }: { r: Resource }) {
  const categories = useCategories();
  const folders = useFolders().filter((f) => f.subjectId === r.subjectId);
  const items = useItems().filter((i) => i.resourceIds.includes(r.id));
  const notes = useNotes().filter((n) => n.resourceIds.includes(r.id));
  const set = (patch: Partial<Resource>) => void update('resources', r.id, patch);
  return (
    <aside className="preview-info">
      <Field label="Name">{(id) => <Saved id={id} required value={r.name} onSave={(name) => set({ name })} />}</Field>
      <Field label="Description">{(id) => <Saved id={id} multiline value={r.description} placeholder="What is this for?" onSave={(description) => set({ description })} />}</Field>
      {r.kind === 'link' && <Field label="Web address">{(id) => <Saved id={id} required value={r.url} onSave={(v) => { const url = safeUrl(v); if (url) set({ url }); else toast('That isn’t a web address, so the old one was kept.', { tone: 'error' }); }} />}</Field>}
      <Field label="Subject">{(id) => <SubjectSelect id={id} value={r.subjectId} onChange={(subjectId) => set({ subjectId, folderId: null })} />}</Field>
      {!!folders.length && <Field label="Folder">{(id) => <Select id={id} value={r.folderId} none="No folder" onChange={(folderId) => set({ folderId })} options={folders.map((f) => ({ value: f.id, label: f.name }))} />}</Field>}
      <Field label="Category">{(id) => <Select id={id} value={r.categoryId} none="No category" onChange={(categoryId) => set({ categoryId })} options={categories.map((c) => ({ value: c.id, label: c.name }))} />}</Field>
      <Field label="Topic">{(id) => <Saved id={id} value={r.topic} placeholder="e.g. Photosynthesis" onSave={(topic) => set({ topic })} />}</Field>
      <Field label="Tags">{(id) => <TagInput id={id} value={r.tags} onChange={(tags) => set({ tags })} />}</Field>
      {!!(items.length + notes.length) && (
        <div className="field"><span className="field-label">Used in</span><ul className="plain-list">
          {items.map((i) => <li key={i.id}><button type="button" className="text-link" onClick={() => { closePreview(); editItem({ id: i.id }); }}><span className="truncate">{i.title}</span></button></li>)}
          {notes.map((n) => <li key={n.id}><button type="button" className="text-link" onClick={() => { closePreview(); openNote(n.id); }}><NotebookPen size={14} aria-hidden /><span className="truncate">{n.title || 'Untitled note'}</span></button></li>)}
        </ul></div>
      )}
      <p className="muted small">{KIND_LABEL[kindOf(r)]}{r.size ? `, ${fmtBytes(r.size)}` : ''}. Added {fmt(toISO(new Date(r.createdAt)), { month: 'long', day: 'numeric', year: 'numeric' })}.</p>
    </aside>
  );
}

export function ResourcePreviewHost() {
  const id = useShell((s) => s.preview);
  const [shown, setShown] = useState<ID | null>(id);
  if (id && id !== shown) setShown(id);
  const r = useRecord('resources', shown);
  const exists = useData((s) => !!shown && s.resources[shown]?.deletedAt === null);
  const close = closePreview;
  if (!r) return null;
  return (
    <Dialog open={!!id && exists} onClose={close} width={1120} className="preview" title={<span className="truncate">{r.name}</span>} onOpenAutoFocus={(e) => e.preventDefault()}
      headExtra={<>
        <IconButton icon={Star} label={r.favorite ? 'Remove from favorites' : 'Add to favorites'} fill={r.favorite} aria-pressed={r.favorite} onClick={() => void update('resources', r.id, { favorite: !r.favorite })} />
        {r.kind === 'file'
          ? <Button size="sm" icon={Download} onClick={async () => { if (!(await download(r))) toast('This file’s contents are missing from this browser.', { tone: 'error' }); }}>Download</Button>
          : <Button size="sm" icon={ExternalLink} onClick={() => openExternal(r.url)}>Open</Button>}
        <MenuButton icon={MoreHorizontal} label="More actions" items={[
          { label: 'New note about this', icon: NotebookPen, onSelect: () => { close(); newNote({ title: r.name, subjectId: r.subjectId, resourceIds: [r.id] }); } },
          r.kind === 'link' && { label: 'Copy link', icon: Copy, onSelect: () => void navigator.clipboard.writeText(r.url).then(() => toast('Link copied'), () => toast('The browser blocked copying.', { tone: 'error' })) },
          'separator',
          { label: 'Delete', icon: Trash2, danger: true, onSelect: () => { close(); removeRecords([{ table: 'resources', id: r.id }], `“${r.name}”`); } },
        ]} />
      </>}>
      <div className="preview-body"><div className="preview-view"><Viewer key={r.blobId ?? r.id} r={r} /></div><Info r={r} /></div>
    </Dialog>
  );
}
