import { ExternalLink, File, FileArchive, FileAudio, FileImage, FileSpreadsheet, FileText, FileVideo, Link2, Presentation, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { addFiles, KIND_LABEL, kindOf, readFile, requestPersistence, type FileKind, type UploadResult } from '@/core/services/files';
import type { Resource } from '@/core/types';
import { confirm, cx, toast, tone } from '@/ui';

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

/** Uploads with feedback. Every failure names the file and says what to do about it. */
export async function upload(files: File[], filing: Parameters<typeof addFiles>[1] = {}, view?: () => void): Promise<UploadResult> {
  if (!files.length) return { added: [], failed: [] };
  if (files.length > 3) toast(`Adding ${files.length} files…`);
  const result = await addFiles(files, filing);
  const n = result.added.length;
  if (n) {
    toast(n === 1 ? `Added ${result.added[0].name}` : `Added ${n} files`, view && { action: { label: 'View', run: view } });
    void requestPersistence();
  }
  if (result.failed.length)
    void confirm({
      title: result.failed.length === 1 ? 'One file wasn’t added' : `${result.failed.length} files weren’t added`, action: 'OK', cancel: 'Close',
      body: <ul className="fail-list">{result.failed.map((f) => <li key={f.name}><strong>{f.name}</strong> {f.reason}</li>)}</ul>,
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
