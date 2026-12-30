/**
 * Just enough of the .zip format for backups, plus reading the zips inside Office files.
 *
 * Files are streamed or sliced rather than loaded, so a backup can be larger than memory, and
 * every entry's checksum is verified, so damage is noticed instead of being restored.
 */
export class ZipError extends Error {}
export interface ZipEntry { name: string; method: number; crc: number; packed: number; size: number; offset: number }

const TABLE = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const addCrc = (crc: number, bytes: Uint8Array) => { for (let i = 0; i < bytes.length; i++) crc = TABLE[(crc ^ bytes[i]) & 255] ^ (crc >>> 8); return crc; };
export async function crc32(blob: Blob): Promise<number> {
  let crc = ~0;
  const reader = blob.stream().getReader();
  for (let r = await reader.read(); !r.done; r = await reader.read()) crc = addCrc(crc, r.value);
  return ~crc >>> 0;
}

const LIMIT = 0xffffffff;
const STORED = 0, DEFLATED = 8;
const view = (size: number) => { const bytes = new Uint8Array(size); return { bytes, v: new DataView(bytes.buffer) }; };
const through = (blob: Blob, stream: CompressionStream | DecompressionStream) => blob.stream().pipeThrough(stream as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
/** Collects a stream, giving up as soon as there is more than expected. */
async function collect(stream: ReadableStream<Uint8Array>, max = Infinity): Promise<Blob> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = stream.getReader();
  for (let r = await reader.read(); !r.done; r = await reader.read()) {
    if ((size += r.value.length) > max) { void reader.cancel().catch(() => {}); throw new ZipError('damaged entry'); }
    chunks.push(r.value);
  }
  return new Blob(chunks as BlobPart[]);
}

export async function writeZip(files: AsyncIterable<{ name: string; data: Blob; compress?: boolean }>): Promise<Blob> {
  const parts: BlobPart[] = [];
  const index: Uint8Array[] = [];
  let at = 0;
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for await (const { name, data, compress } of files) {
    const crc = await crc32(data);
    const packed = compress ? await collect(through(data, new CompressionStream('deflate-raw'))) : data;
    const label = new TextEncoder().encode(name);
    // The local header and the index entry share a layout, two bytes apart.
    const header = (size: number, signature: number, shift: 0 | 2) => {
      const { bytes, v } = view(size + label.length);
      v.setUint32(0, signature, true);
      if (shift) v.setUint16(4, 20, true);
      v.setUint16(4 + shift, 20, true);
      v.setUint16(6 + shift, 0x0800, true); // Names are UTF-8.
      v.setUint16(8 + shift, compress ? DEFLATED : STORED, true);
      v.setUint16(10 + shift, time, true);
      v.setUint16(12 + shift, date, true);
      v.setUint32(14 + shift, crc, true);
      v.setUint32(18 + shift, packed.size, true);
      v.setUint32(22 + shift, data.size, true);
      v.setUint16(26 + shift, label.length, true);
      bytes.set(label, size);
      return { bytes, v };
    };
    const entry = header(46, 0x02014b50, 2);
    entry.v.setUint32(42, at, true);
    index.push(entry.bytes);
    parts.push(header(30, 0x04034b50, 0).bytes as BlobPart, packed);
    at += 30 + label.length + packed.size;
    if (at > LIMIT || index.length > 65_000) throw new ZipError('too large');
  }
  const length = index.reduce((n, e) => n + e.length, 0);
  if (at + length > LIMIT) throw new ZipError('too large');
  const { bytes: end, v } = view(22);
  v.setUint32(0, 0x06054b50, true);
  v.setUint16(8, index.length, true);
  v.setUint16(10, index.length, true);
  v.setUint32(12, length, true);
  v.setUint32(16, at, true);
  return new Blob([...parts, ...(index as BlobPart[]), end as BlobPart], { type: 'application/zip' });
}

export async function readZip(file: Blob): Promise<Map<string, ZipEntry>> {
  const bytes = async (from: number, to: number) => new DataView(await file.slice(from, to).arrayBuffer());
  const tailAt = Math.max(0, file.size - 65_557);
  const tail = await bytes(tailAt, file.size);
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new ZipError('not a zip');
  const count = tail.getUint16(end + 10, true), length = tail.getUint32(end + 12, true), start = tail.getUint32(end + 16, true);
  if (start + length > tailAt + end) throw new ZipError('cut short');
  const dir = await bytes(start, start + length);
  const entries = new Map<string, ZipEntry>();
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > dir.byteLength || dir.getUint32(p, true) !== 0x02014b50) throw new ZipError('damaged index');
    const nameLength = dir.getUint16(p + 28, true);
    if (p + 46 + nameLength > dir.byteLength) throw new ZipError('damaged index');
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, p + 46, nameLength));
    entries.set(name, { name, method: dir.getUint16(p + 10, true), crc: dir.getUint32(p + 16, true), packed: dir.getUint32(p + 20, true), size: dir.getUint32(p + 24, true), offset: dir.getUint32(p + 42, true) });
    p += 46 + nameLength + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
  }
  return entries;
}

/** One entry's contents. Throws if they are not exactly what was put in. */
export async function unpack(file: Blob, e: ZipEntry, { type = '', limit = LIMIT }: { type?: string; limit?: number } = {}): Promise<Blob> {
  if (e.size > limit) throw new ZipError('too large');
  const head = new DataView(await file.slice(e.offset, e.offset + 30).arrayBuffer());
  if (head.byteLength < 30 || head.getUint32(0, true) !== 0x04034b50) throw new ZipError('damaged entry');
  const from = e.offset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  let data = file.slice(from, from + e.packed, type);
  if (e.method === DEFLATED) {
    try { data = (await collect(through(data, new DecompressionStream('deflate-raw')), e.size)).slice(0, undefined, type); } catch { throw new ZipError('damaged entry'); }
  } else if (e.method !== STORED) throw new ZipError('unsupported');
  if (data.size !== e.size || (await crc32(data)) !== e.crc) throw new ZipError('damaged entry');
  return data;
}
