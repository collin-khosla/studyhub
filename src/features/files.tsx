import { ExternalLink, File, FileArchive, FileAudio, FileImage, FileSpreadsheet, FileText, FileVideo, Link2, Presentation, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { addFiles, KIND_LABEL, kindOf, readFile, type FileKind, type UploadResult } from '@/core/services/files';
import { holdOpen } from '@/core/state/unsaved';
import { get } from '@/core/store';
import type { Resource } from '@/core/types';
import { Button, confirm, cx, toast, tone } from '@/ui';

const ICON: Record<FileKind, LucideIcon> = { pdf: FileText, image: FileImage, doc: FileText, slides: Presentation, sheet: FileSpreadsheet, text: FileText, audio: FileAudio, video: FileVideo, archive: FileArchive, link: Link2, other: File };
const COLOR: Record<FileKind, string> = { pdf: '#D2432E', image: '#8A3B8F', doc: '#2F55D4', slides: '#C2571A', sheet: '#1C8258', text: '#56645F', audio: '#C73866', video: '#0B7F92', archive: '#B4770C', link: '#0B7F92', other: '#56645F' };

export function FileGlyph({ resource, large }: { resource: Resource; large?: boolean }) {
  const kind = kindOf(resource);
  const Icon = resource.kind === 'link' && large ? ExternalLink : ICON[kind];
  if (large && resource.thumb) return <span className="file-thumb"><img src={resource.thumb} alt="" loading="lazy" /></span>;
  return (
    <span className={cx('file-glyph tone', large && 'large')} style={tone(COLOR[kind])}>
      <Icon size={large ? 30 : 17} strokeWidth={large ? 1.6 : 2} aria-hidden />
      {large && <span>{resource.kind === 'link' ? new URL(resource.url || 'https://link').hostname.replace(/^www\./, '') : KIND_LABEL[kind]}</span>}
    </span>
  );
}

export function chooseFiles(accept?: string): Promise<File[]> {
  return new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: accept ?? '' });
    input.dataset.testid = 'file-chooser';
    input.style.display = 'none';
    input.onchange = () => { resolve([...(input.files ?? [])]); input.remove(); };
    input.oncancel = () => { resolve([]); input.remove(); };
    document.body.append(input);
    input.click();
  });
}

/** All uploads under way, added together. */
export const useUploads = create<{ done: number; total: number; name: string; stop: (() => void)[] }>()(() => ({ done: 0, total: 0, name: '', stop: [] }));

/** Appears only when adding files takes long enough to wonder about. */
export function UploadStatus() {
  const { done, total, name, stop } = useUploads();
  const [slow, setSlow] = useState(false);
  const busy = total > 0;
  useEffect(() => { if (!busy) return; const t = setTimeout(() => setSlow(true), 500); return () => { clearTimeout(t); setSlow(false); }; }, [busy]);
  if (!busy || !slow) return null;
  return (
    <div className="upload-bar" role="status">
      <span><strong>Adding {Math.min(done + 1, total)} of {total}</strong><small className="truncate">{name}</small></span>
      <Button size="sm" variant="ghost" onClick={() => stop.forEach((s) => s())}>Stop</Button>
      <i style={{ width: `${(done / total) * 100}%` }} aria-hidden />
    </div>
  );
}

/** Uploads with feedback. Every failure names the file and says what to do about it. */
export async function upload(files: File[], filing: Parameters<typeof addFiles>[1] = {}, view?: () => void, copies = false): Promise<UploadResult> {
  if (!files.length) return { added: [], failed: [], same: [] };
  const release = holdOpen();
  const cancel = new AbortController();
  const stop = () => cancel.abort();
  let counted = 0;
  useUploads.setState((s) => ({ total: s.total + files.length, stop: [...s.stop, stop] }));
  const count = (to: number, name = '') => { useUploads.setState((s) => ({ done: s.done + to - counted, name })); counted = to; };
  const result = await addFiles(files, filing, { onProgress: count, copies, signal: cancel.signal }).finally(() => {
    release();
    useUploads.setState((s) => { const rest = s.stop.filter((x) => x !== stop); return rest.length ? { stop: rest, total: s.total - files.length, done: s.done - counted } : { done: 0, total: 0, name: '', stop: [] }; });
  });
  const n = result.added.length;
  const left = files.length - n - result.failed.length - result.same.length;
  if (left > 0) toast(`Stopped. ${n} of ${files.length} files were added.`);
  if (result.same.length) {
    const [{ file, as }] = result.same;
    const where = get('subjects', as.subjectId)?.name;
    toast(result.same.length === 1 ? `${file.name} is already here${as.name !== file.name.replace(/\.[^.]+$/, '') ? ` as “${as.name}”` : ''}${where ? `, in ${where}` : ''}` : `${result.same.length} files were already here, so they weren’t added again`,
      { action: { label: 'Add anyway', run: () => void upload(result.same.map((s) => s.file), filing, view, true) } });
  }
  if (n && !left) toast(n === 1 ? `Added ${result.added[0].name}` : `Added ${n} files`, view && { action: { label: 'View', run: view } });
  if (result.failed.length)
    void confirm({
      title: result.failed.length === 1 ? 'One file wasn’t added' : `${result.failed.length} files weren’t added`, action: 'OK', cancel: '',
      body: <ul className="fail-list">{result.failed.map((f, i) => <li key={i}><strong>{f.name}</strong> {f.reason}</li>)}</ul>,
    });
  return result;
}

/** Loads a stored file only while something is showing it. */
export function useBlobUrl(resource: Resource | undefined) {
  const [state, setState] = useState<{ url: string | null; blob: Blob | null; status: 'loading' | 'ready' | 'missing' }>({ url: null, blob: null, status: 'loading' });
  const blobId = resource?.blobId;
  useEffect(() => {
    let url: string | null = null;
    let live = true;
    setState({ url: null, blob: null, status: 'loading' });
    if (!resource || !blobId) return;
    readFile(resource).then((blob) => {
      if (!live) return;
      if (!blob) return setState({ url: null, blob: null, status: 'missing' });
      url = URL.createObjectURL(blob);
      setState({ url, blob, status: 'ready' });
    }, () => live && setState({ url: null, blob: null, status: 'missing' }));
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
    // Only the stored file matters here; renaming a resource must not reload it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blobId]);
  return state;
}
