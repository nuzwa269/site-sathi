/** Minimal strict ZIP. Writes with Blob parts so large files never sit in one buffer; reads only what this app writes. */
import { deflateSync, Inflate } from 'fflate';
import { listZip } from '../media/scan';
import { sha256 } from '../core/hash';
const TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(b: Uint8Array): number { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]!) & 255]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
export class BackupError extends Error { constructor(public code: string, public detail = '') { super(code); this.name = 'BackupError'; } }
export const LIMITS = { file: 3.9 * 1024 ** 3, entries: 60000, json: 512 * 1024 ** 2, ratio: 200 };

export class ZipWriter {
  #parts: BlobPart[] = []; #dir: Uint8Array[] = []; #at = 0; #n = 0;
  readonly entries: { name: string; bytes: number; sha256: string }[] = [];
  constructor(private track = true) {}
  async add(name: string, data: Uint8Array, compress: boolean) {
    const body = compress ? deflateSync(data, { level: 6 }) : data;
    const nm = new TextEncoder().encode(name), crc = crc32(data), method = compress ? 8 : 0;
    const h = new DataView(new ArrayBuffer(30 + nm.length));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, method, true); h.setUint16(10, 0, true); h.setUint16(12, 0x21, true);
    h.setUint32(14, crc, true); h.setUint32(18, body.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nm.length, true);
    new Uint8Array(h.buffer).set(nm, 30);
    const c = new DataView(new ArrayBuffer(46 + nm.length));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, method, true); c.setUint16(14, 0x21, true);
    c.setUint32(16, crc, true); c.setUint32(20, body.length, true); c.setUint32(24, data.length, true); c.setUint16(28, nm.length, true); c.setUint32(42, this.#at, true);
    new Uint8Array(c.buffer).set(nm, 46);
    this.#parts.push(h.buffer, new Blob([body as Uint8Array<ArrayBuffer>])); this.#dir.push(new Uint8Array(c.buffer));
    this.#at += 30 + nm.length + body.length; this.#n++;
    if (this.#at > LIMITS.file || this.#n > LIMITS.entries) throw new BackupError('tooLarge');
    if (this.track) this.entries.push({ name, bytes: data.length, sha256: await sha256(data) });
  }
  finish(type: string): Blob {
    const size = this.#dir.reduce((n, d) => n + d.length, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, this.#n, true); e.setUint16(10, this.#n, true); e.setUint32(12, size, true); e.setUint32(16, this.#at, true);
    return new Blob([...this.#parts, ...(this.#dir as Uint8Array<ArrayBuffer>[]), e.buffer], { type });
  }
}
const bytesOf = async (b: Blob) => new Uint8Array(await b.arrayBuffer());
export interface StrictEntry { name: string; method: number; csize: number; size: number; crc: number; at: number }
export class StrictZip {
  private constructor(private blob: Blob, readonly entries: Map<string, StrictEntry>) {}
  /** Rejects odd names, duplicates, encryption, zip64, gaps, overlaps, trailing data and excessive expansion. */
  static async open(blob: Blob, allow: RegExp): Promise<StrictZip> {
    if (blob.size < 22 || blob.size > LIMITS.file) throw new BackupError(blob.size < 22 ? 'notBackup' : 'tooLarge');
    const eocd = await bytesOf(blob.slice(blob.size - 22)), dv = new DataView(eocd.buffer);
    if (dv.getUint32(0, true) !== 0x06054b50) throw new BackupError('notBackup');
    const n = dv.getUint16(10, true), dsize = dv.getUint32(12, true), dat = dv.getUint32(16, true);
    if (n > LIMITS.entries || dat + dsize + 22 !== blob.size) throw new BackupError('damaged', 'directory');
    const dir = await bytesOf(blob.slice(dat));
    new DataView(dir.buffer).setUint32(dir.length - 22 + 16, 0, true); // make offsets relative for the shared parser
    const list = listZip(dir);
    if (!list || list.length !== n) throw new BackupError('damaged', 'directory');
    const out = new Map<string, StrictEntry>();
    let at = 0;
    for (const z of list) {
      if (!allow.test(z.name)) throw new BackupError('unsafePath', z.name.slice(0, 80));
      if (out.has(z.name)) throw new BackupError('duplicateMember', z.name);
      if (z.flags & ~0x0800 || (z.method !== 0 && z.method !== 8) || z.offset !== at) throw new BackupError('damaged', z.name);
      if (z.method === 8 && (z.size > LIMITS.json || z.size > 4096 + z.csize * LIMITS.ratio * 5)) throw new BackupError('expansion', z.name);
      if (z.method === 0 && z.size !== z.csize) throw new BackupError('damaged', z.name);
      const h = await bytesOf(blob.slice(at, at + 30 + 512)), hv = new DataView(h.buffer);
      const nl = hv.getUint16(26, true);
      if (hv.getUint32(0, true) !== 0x04034b50 || hv.getUint16(28, true) !== 0 || new TextDecoder().decode(h.subarray(30, 30 + nl)) !== z.name || hv.getUint32(18, true) !== z.csize || hv.getUint16(8, true) !== z.method) throw new BackupError('damaged', z.name);
      out.set(z.name, { name: z.name, method: z.method, csize: z.csize, size: z.size, crc: z.crc, at: at + 30 + nl });
      at += 30 + nl + z.csize;
    }
    if (at !== dat) throw new BackupError('unexpectedPayload');
    return new StrictZip(blob, out);
  }
  async read(name: string): Promise<Uint8Array> {
    const z = this.entries.get(name);
    if (!z) throw new BackupError('missingMember', name);
    const raw = await bytesOf(this.blob.slice(z.at, z.at + z.csize));
    let out = raw;
    if (z.method === 8) {
      out = new Uint8Array(z.size); let n = 0, fin = false;
      try { const inf = new Inflate((c, f) => { if (n + c.length > z.size) throw new BackupError('expansion', name); out.set(c, n); n += c.length; fin = f; }); for (let i = 0; i < raw.length; i += 65536) inf.push(raw.subarray(i, i + 65536), i + 65536 >= raw.length); }
      catch (e) { throw e instanceof BackupError ? e : new BackupError('damaged', name); }
      if (n !== z.size || !fin) throw new BackupError('damaged', name);
    }
    if (crc32(out) !== z.crc) throw new BackupError('damaged', name);
    return out;
  }
}
