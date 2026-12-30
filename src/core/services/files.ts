import { newId } from '../id';
import { safeUrl } from '../schema';
import { commit, getAdapter, list } from '../store';
import type { ID, Op, Resource } from '../types';
import { build } from './records';

export type FileKind = 'pdf' | 'image' | 'doc' | 'slides' | 'sheet' | 'text' | 'audio' | 'video' | 'archive' | 'link' | 'other';
export const KIND_LABEL: Record<FileKind, string> = {
  pdf: 'PDF', image: 'Image', doc: 'Document', slides: 'Slides', sheet: 'Spreadsheet', text: 'Text', audio: 'Audio', video: 'Video', archive: 'Archive', link: 'Link', other: 'File',
};
const EXT: Record<string, FileKind> = {
  pdf: 'pdf', png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image', svg: 'image', heic: 'image', avif: 'image', bmp: 'image',
  doc: 'doc', docx: 'doc', odt: 'doc', rtf: 'doc', pages: 'doc', epub: 'doc', ppt: 'slides', pptx: 'slides', odp: 'slides', key: 'slides',
  xls: 'sheet', xlsx: 'sheet', ods: 'sheet', csv: 'sheet', numbers: 'sheet', txt: 'text', md: 'text', json: 'text', py: 'text', js: 'text', java: 'text', c: 'text', cpp: 'text', html: 'text', css: 'text', tex: 'text',
  mp3: 'audio', m4a: 'audio', wav: 'audio', ogg: 'audio', mp4: 'video', mov: 'video', webm: 'video', zip: 'archive',
};
const BLOCKED = new Set(['exe', 'msi', 'bat', 'cmd', 'com', 'scr', 'dmg', 'pkg', 'app', 'deb', 'rpm', 'apk', 'jar', 'vbs', 'ps1', 'lnk']);
export const MAX_FILE = 250 * 1024 * 1024;

export const extOf = (name: string) => (name.includes('.') ? name.split('.').pop()!.toLowerCase() : '');
export const kindOf = (r: Pick<Resource, 'kind' | 'fileName' | 'mime'>): FileKind => {
  if (r.kind === 'link') return 'link';
  const byExt = EXT[extOf(r.fileName)];
  if (byExt) return byExt;
  const [major] = r.mime.split('/');
  return major === 'image' || major === 'audio' || major === 'video' || major === 'text' ? major : 'other';
};
export const fmtBytes = (n: number) => {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n;
  let u = -1;
  do { v /= 1024; u++; } while (v >= 1024 && u < units.length - 1);
  return `${v >= 100 ? Math.round(v) : v.toFixed(1).replace(/\.0$/, '')} ${units[u]}`;
};

/** A small preview stored with the record, so grids never have to open full files. */
async function thumbnail(file: Blob): Promise<string | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 480 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const url = canvas.toDataURL('image/webp', 0.8);
    return /^data:image\/(webp|png)/.test(url) ? url : null;
  } catch {
    return null; // Formats the browser can't decode, such as HEIC, fall back to an icon.
  }
}

export const storageEstimate = async () => {
  try {
    const e = await navigator.storage.estimate();
    return { usage: e.usage ?? 0, quota: e.quota ?? 0 };
  } catch { return null; }
};
/** Asks the browser not to evict data when disk space runs low. */
export const requestPersistence = async (): Promise<boolean> => {
  try { return (await navigator.storage.persisted()) || (await navigator.storage.persist()); } catch { return false; }
};

const problemWith = async (file: File): Promise<string | null> => {
  if (BLOCKED.has(extOf(file.name))) return 'Programs and installers can’t be stored here.';
  if (file.size === 0) return 'The file is empty, or it is a folder. Add the files inside it instead.';
  if (file.size > MAX_FILE) return `It is ${fmtBytes(file.size)}. The limit is ${fmtBytes(MAX_FILE)} per file.`;
  const space = await storageEstimate();
  if (space && space.quota && space.usage + file.size > space.quota * 0.98) return 'There isn’t enough browser storage left for it.';
  return null;
};

export interface UploadResult { added: Resource[]; failed: { name: string; reason: string }[]; /** Already stored, byte for byte, so not added again. */ same: { file: File; as: Resource }[] }

const sameBytes = async (a: Blob, b: Blob) => {
  const STEP = 4 * 1024 * 1024;
  for (let at = 0; at < a.size; at += STEP) {
    const [x, y] = (await Promise.all([a, b].map((f) => f.slice(at, at + STEP).arrayBuffer()))).map((v) => new Uint8Array(v));
    if (x.length !== y.length || x.some((v, i) => v !== y[i])) return false;
  }
  return true;
};
/** Only files of exactly the same size are opened and compared, which is almost never more than one. */
const findSame = async (blob: Blob): Promise<Resource | null> => {
  for (const r of list('resources')) {
    if (r.kind !== 'file' || r.size !== blob.size) continue;
    const stored = await readFile(r).catch(() => null);
    if (stored && stored.size === blob.size && (await sameBytes(blob, stored))) return r;
  }
  return null;
};
/** What a PDF must start with. Anything else with that name isn't one, whatever it claims. */
export const isPdf = async (blob: Blob) => (await blob.slice(0, 1024).text()).includes('%PDF-');
type Filing = Partial<Pick<Resource, 'subjectId' | 'folderId' | 'categoryId' | 'topic' | 'tags'>>;

/** Saves files one by one, so a single bad file never costs the rest of the batch. */
export async function addFiles(files: Iterable<File>, filing: Filing = {}, { onProgress, copies, signal }: { onProgress?: (done: number, name: string) => void; /** Add files even if they are stored already. */ copies?: boolean; signal?: AbortSignal } = {}): Promise<UploadResult> {
  const all = [...files];
  const result: UploadResult = { added: [], failed: [], same: [] };
  for (const [i, file] of all.entries()) {
    if (signal?.aborted) break;
    onProgress?.(i, file.name);
    const problem = await problemWith(file);
    if (problem) result.failed.push({ name: file.name, reason: problem });
    else {
      try {
        const mime = file.type || (extOf(file.name) === 'pdf' ? 'application/pdf' : '');
        const blobId = newId();
        // Not read into memory here. Storage copies it piece by piece, and fails cleanly if it disappears meanwhile.
        const blob = file.slice(0, file.size, mime);
        const as = copies ? null : await findSame(blob);
        if (as) { result.same.push({ file, as }); continue; }
        const isImage = kindOf({ kind: 'file', fileName: file.name, mime }) === 'image';
        const record = build('resources', {
          kind: 'file', name: file.name.replace(/\.[^.]+$/, '') || file.name, fileName: file.name, mime, size: file.size, blobId,
          thumb: isImage ? await thumbnail(blob) : null, ...filing,
        });
        await commit([{ op: 'putBlob', id: blobId, blob }, { op: 'put', table: 'resources', value: record }]);
        result.added.push(record);
      } catch (e) {
        result.failed.push({ name: file.name, reason: e instanceof Error && e.name === 'StorageError' ? e.message : 'It could not be read. Check that you still have access to it.' });
      }
    }
  }
  return result;
}

/** Null if it isn't a web address or couldn't be saved. */
export async function addLink(url: string, name: string, filing: Filing & { description?: string } = {}): Promise<Resource | null> {
  const safe = safeUrl(url);
  if (!safe) return null;
  const record = build('resources', { kind: 'link', url: safe, name: name.trim() || new URL(safe).hostname.replace(/^www\./, ''), ...filing });
  const op: Op = { op: 'put', table: 'resources', value: record };
  return commit([op]).then(() => record, () => null);
}

export const readFile = (r: Resource): Promise<Blob | null> => (r.blobId ? getAdapter().getBlob(r.blobId) : Promise.resolve(null));

export function saveAs(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
export async function download(r: Resource): Promise<boolean> {
  const blob = await readFile(r);
  if (blob) saveAs(blob, r.fileName || r.name);
  return !!blob;
}
export const openExternal = (url: string) => {
  const safe = safeUrl(url);
  if (safe) window.open(safe, '_blank', 'noopener,noreferrer');
};
export const resourcesByIds = (ids: ID[]) => {
  const all = new Map(list('resources').map((r) => [r.id, r]));
  return ids.flatMap((id) => all.get(id) ?? []);
};
