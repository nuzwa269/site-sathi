/**
 * Media admission: byte-level inspection shared by every input path (paste, files, camera, share, drop,
 * duplicate, restore, merge) and repeated in the storage engine immediately before a write.
 * Pure functions, no DOM, no logging: nothing about a rejected file leaves the caller's memory.
 */
import { Inflate, inflateSync, unzlibSync } from 'fflate';

export type Kind = 'jpeg' | 'png' | 'webp' | 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'dxf' | 'text' | 'csv';
export type RejectReason =
  | 'video' | 'animated' | 'motionPhoto' | 'needsConversion' | 'activeContent' | 'embeddedMedia' | 'encrypted'
  | 'unverifiableCad' | 'legacyOffice' | 'macro' | 'archive' | 'markup' | 'unknown' | 'corrupt' | 'empty' | 'audio';
export type Inspection =
  | { ok: true; kind: Kind; mime: string; ext: string; image: boolean }
  | { ok: false; reason: RejectReason; /** a still-only copy that passed the same inspection */ still?: { bytes: Uint8Array; kind: Kind } };

export const MIME: Record<Kind, string> = {
  jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf', dxf: 'image/vnd.dxf', text: 'text/plain', csv: 'text/csv',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
const ok = (kind: Kind): Inspection => ({ ok: true, kind, mime: MIME[kind], ext: kind === 'jpeg' ? 'jpg' : kind === 'text' ? 'txt' : kind, image: kind === 'jpeg' || kind === 'png' || kind === 'webp' });
const no = (reason: RejectReason): Inspection => ({ ok: false, reason });

const u32 = (b: Uint8Array, i: number) => ((b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!) >>> 0;
const l32 = (b: Uint8Array, i: number) => (b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16) | (b[i + 3]! << 24)) >>> 0;
const l16 = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8);
export const ascii = (b: Uint8Array, i: number, n: number) => { let s = ''; for (let k = i; k < Math.min(i + n, b.length); k++) s += String.fromCharCode(b[k]!); return s; };
const latin = (b: Uint8Array) => new TextDecoder('latin1').decode(b);
export function indexOf(b: Uint8Array, needle: string, from = 0): number {
  const c0 = needle.charCodeAt(0), n = needle.length;
  for (let i = b.indexOf(c0, from); i >= 0 && i + n <= b.length; i = b.indexOf(c0, i + 1)) {
    let k = 1; while (k < n && b[i + k] === needle.charCodeAt(k)) k++;
    if (k === n) return i;
  }
  return -1;
}

const IMAGE_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'mif1', 'avif', 'mif2', 'miaf']);
const SEQ_BRANDS = new Set(['hevc', 'hevx', 'msf1', 'avis']);
const BRAND = /^(?:isom|iso[2-9a-c]|mp4[12v]|avc1|M4[VPAB] |qt {2}|3g[pges2][0-9a-z]|3g2[a-c]|dash|msdh|msix|mmp4|MSNV|NDS[CHMPSX]|F4[VPAB] |f4v |ndsc|hvc1|dby1|XAVC|CAEP|crx |mj[ps]2|KDDI|M4V[HP]|cmf[cs2])$/;
const MP4_BOXES = new Set(['moov', 'mdat', 'wide', 'pnot', 'moof', 'styp', 'sidx', 'skip', 'free', 'uuid']);

/** What a file starts as, when it starts as time-based media. */
export function sniffTimeBased(b: Uint8Array): 'video' | 'audio' | null {
  if (b.length < 4) return null;
  const a4 = ascii(b, 0, 4), box = ascii(b, 4, 4);
  if (box === 'ftyp') { const br = ascii(b, 8, 4); if (IMAGE_BRANDS.has(br)) return null; return br === 'M4A ' ? 'audio' : 'video'; }
  if (b.length > 12 && MP4_BOXES.has(box) && (u32(b, 0) >= 8 || u32(b, 0) === 1)) return 'video';
  if (u32(b, 0) === 0x1a45dfa3) return 'video';
  if (a4 === 'RIFF') { const t = ascii(b, 8, 4); if (t === 'AVI ' || t === 'AVIX' || t === 'ACON') return 'video'; if (t === 'WAVE') return 'audio'; }
  if (a4.startsWith('FLV') && b[3] === 1) return 'video';
  if (u32(b, 0) === 0x3026b275) return 'video';
  if (a4 === 'OggS') return 'video';
  if (a4 === '.RMF' || a4 === 'FWS\x09' || /^[FCZ]WS/.test(a4)) return 'video';
  const w = u32(b, 0);
  if (w === 0x000001ba || w === 0x000001b3 || (w >>> 8 === 1 && (w & 0xff) >= 0xb0) || w === 0x00000001) return 'video';
  if (b[0] === 0x47 && b.length > 376 && b[188] === 0x47 && b[376] === 0x47) return 'video';
  if (b.length > 388 && b[4] === 0x47 && b[196] === 0x47 && b[388] === 0x47) return 'video';
  if (ascii(b, 0, 3) === 'ID3' || a4 === 'fLaC' || ascii(b, 0, 5) === '#!AMR') return 'audio';
  if (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0 && b[1] !== 0xff && (b[1]! & 0x18) !== 0x08 && b[1] !== 0xd8 && (b[1]! & 0x06) !== 0) return 'audio';
  return null;
}

/** Search a whole buffer for a video container hidden behind other content. */
export function containsVideo(b: Uint8Array): boolean {
  for (let i = indexOf(b, 'ftyp'); i >= 0; i = indexOf(b, 'ftyp', i + 1)) {
    const br = ascii(b, i + 4, 4);
    if (i >= 4 && u32(b, i - 4) >= 12 && u32(b, i - 4) < 4096 && (BRAND.test(br) || SEQ_BRANDS.has(br))) return true;
  }
  for (let i = b.indexOf(0x1a); i >= 0; i = b.indexOf(0x1a, i + 1)) {
    if (b[i + 1] === 0x45 && b[i + 2] === 0xdf && b[i + 3] === 0xa3) { const t = ascii(b, i, 80); if (t.includes('webm') || t.includes('matroska')) return true; }
  }
  for (let i = indexOf(b, 'RIFF'); i >= 0; i = indexOf(b, 'RIFF', i + 1)) if (/^AVI[ X]LIST/.test(ascii(b, i + 8, 8))) return true;
  for (let i = indexOf(b, 'FLV\x01'); i >= 0; i = indexOf(b, 'FLV\x01', i + 1)) if (u32(b, i + 5) === 9) return true;
  for (let i = indexOf(b, 'moov'); i >= 4; i = indexOf(b, 'moov', i + 1)) if (ascii(b, i + 8, 4) === 'mvhd') return true;
  return indexOf(b, 'data:video/') >= 0;
}

const concat = (parts: Uint8Array[]) => { const o = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let i = 0; for (const p of parts) { o.set(p, i); i += p.length; } return o; };
export { concat };

/* ---------- JPEG ---------- */
interface JpegSeg { marker: number; start: number; end: number }
export function jpegSegments(b: Uint8Array): { segs: JpegSeg[]; end: number } | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  const segs: JpegSeg[] = [];
  let i = 2, sof = false, sos = false;
  while (i + 1 < b.length) {
    if (b[i] !== 0xff) return null;
    while (b[i + 1] === 0xff) i++;
    const m = b[i + 1]!;
    if (m === 0xd9) return sof && sos ? { segs, end: i + 2 } : null;
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
    if (i + 4 > b.length) return null;
    const len = (b[i + 2]! << 8) | b[i + 3]!;
    if (len < 2 || i + 2 + len > b.length) return null;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) sof = true;
    let end = i + 2 + len;
    if (m === 0xda) {
      sos = true;
      while (end + 1 < b.length && !(b[end] === 0xff && b[end + 1] !== 0 && !(b[end + 1]! >= 0xd0 && b[end + 1]! <= 0xd7) && b[end + 1] !== 0xff)) end++;
      if (end + 1 >= b.length) return null;
    }
    segs.push({ marker: m, start: i, end });
    i = end;
  }
  return null;
}
const MOTION = /MotionPhoto|MicroVideo|Container:Directory|GCamera|MotionPhoto_Data|video\/mp4|video\/quicktime/;
const XMP_ID = 'http://ns.adobe.com/x';
function jpegStill(b: Uint8Array, j: NonNullable<ReturnType<typeof jpegSegments>>): Uint8Array {
  const parts = [b.subarray(0, 2)];
  for (const s of j.segs) {
    const app = s.marker >= 0xe0 && s.marker <= 0xef;
    const seg = b.subarray(s.start, s.end);
    if (app && s.marker !== 0xe0 && (ascii(seg, 4, XMP_ID.length) === XMP_ID || ascii(seg, 4, 4) === 'MPF\0' || containsVideo(seg) || MOTION.test(latin(seg)))) continue;
    parts.push(seg);
  }
  parts.push(new Uint8Array([0xff, 0xd9]));
  return concat(parts);
}
function inspectJpeg(b: Uint8Array): Inspection {
  const j = jpegSegments(b);
  if (!j) return containsVideo(b) ? no('video') : no('corrupt');
  const motionTag = j.segs.some((s) => s.marker >= 0xe1 && s.marker <= 0xef && MOTION.test(latin(b.subarray(s.start, s.end))));
  if (j.end === b.length && !motionTag && !containsVideo(b)) return ok('jpeg');
  const still = jpegStill(b, j);
  const again = jpegSegments(still);
  if (!again || again.end !== still.length || containsVideo(still)) return no('motionPhoto');
  return { ok: false, reason: 'motionPhoto', still: { bytes: still, kind: 'jpeg' } };
}
/* ---------- PNG ---------- */
export function pngChunks(b: Uint8Array): { chunks: { type: string; start: number; end: number }[]; end: number } | null {
  if (u32(b, 0) !== 0x89504e47 || u32(b, 4) !== 0x0d0a1a0a) return null;
  const chunks: { type: string; start: number; end: number }[] = [];
  let i = 8;
  while (i + 12 <= b.length) {
    const end = i + 12 + u32(b, i), type = ascii(b, i + 4, 4);
    if (end > b.length || !/^[A-Za-z]{4}$/.test(type)) return null;
    chunks.push({ type, start: i, end });
    if (type === 'IEND') return chunks[0]!.type === 'IHDR' && chunks.some((c) => c.type === 'IDAT') ? { chunks, end } : null;
    i = end;
  }
  return null;
}
const PNG_KEEP = new Set(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'pHYs', 'sBIT', 'bKGD']);
export const pngClean = (b: Uint8Array) => { const c = pngChunks(b)!; return concat([b.subarray(0, 8), ...c.chunks.filter((x) => PNG_KEEP.has(x.type)).map((x) => b.subarray(x.start, x.end))]); };
function inspectPng(b: Uint8Array): Inspection {
  const c = pngChunks(b);
  if (!c) return containsVideo(b) ? no('video') : no('corrupt');
  if (c.chunks.some((x) => x.type === 'acTL' || x.type === 'fdAT')) return no('animated');
  if (c.end === b.length && !containsVideo(b)) return ok('png');
  const bytes = pngClean(b);
  return containsVideo(bytes) ? no('motionPhoto') : { ok: false, reason: 'motionPhoto', still: { bytes, kind: 'png' } };
}
/* ---------- WebP ---------- */
export function webpChunks(b: Uint8Array) {
  if (ascii(b, 0, 4) !== 'RIFF' || ascii(b, 8, 4) !== 'WEBP') return null;
  const end = 8 + l32(b, 4);
  if (end > b.length) return null;
  const chunks: { type: string; start: number; end: number }[] = [];
  for (let i = 12; i + 8 <= end;) { const e = i + 8 + l32(b, i + 4); if (e > end) return null; chunks.push({ type: ascii(b, i, 4), start: i, end: Math.min(end, e + (e & 1)) }); i = e + (e & 1); }
  return { chunks, end };
}
function inspectWebp(b: Uint8Array): Inspection {
  const c = webpChunks(b);
  if (!c) return no('corrupt');
  if (c.chunks.some((x) => x.type === 'ANIM' || x.type === 'ANMF')) return no('animated');
  if (!c.chunks.some((x) => x.type === 'VP8 ' || x.type === 'VP8L')) return no('corrupt');
  if (c.chunks.some((x) => !['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ICCP', 'EXIF', 'XMP '].includes(x.type))) return no('unknown');
  if (c.end === b.length && !containsVideo(b)) return ok('webp');
  const bytes = b.slice(0, c.end);
  return containsVideo(bytes) ? no('motionPhoto') : { ok: false, reason: 'motionPhoto', still: { bytes, kind: 'webp' } };
}
/* ---------- PDF ---------- */
const PDF_ACTIVE = /\/(?:RichMedia\w*|Movie|Sound|Rendition|Screen|3D|U3D|PRC|EmbeddedFiles?|Filespec|FileAttachment|JavaScript|JS|Launch|XFA|ImportData|SubmitForm|GoToE|Flash)(?![A-Za-z0-9])/;
const PDF_OK_FILTERS = new Set(['FlateDecode', 'Fl', 'DCTDecode', 'DCT', 'JPXDecode', 'CCITTFaxDecode', 'CCF', 'JBIG2Decode', 'ASCIIHexDecode', 'AHx', 'ASCII85Decode', 'A85', 'LZWDecode', 'LZW', 'RunLengthDecode', 'RL']);
const unhex = (s: string) => s.replace(/#([0-9a-fA-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
const MAX_INFLATE = 256 * 1024 * 1024;
function inflateCapped(data: Uint8Array): Uint8Array | null {
  // Bounded inflate: a decompression bomb is refused rather than expanded.
  const parts: Uint8Array[] = []; let n = 0;
  try {
    const raw = data.subarray(2);
    const inf = new Inflate((c) => { n += c.length; if (n > MAX_INFLATE) throw new Error('too large'); parts.push(c); });
    for (let i = 0; i < raw.length; i += 65536) inf.push(raw.subarray(i, i + 65536), i + 65536 >= raw.length);
  } catch { if (!n || n > MAX_INFLATE) { try { return n > MAX_INFLATE ? null : unzlibSync(data); } catch { return null; } } }
  return concat(parts);
}
function inspectPdf(b: Uint8Array): Inspection {
  const tail = latin(b.subarray(Math.max(0, b.length - 2048)));
  const eof = tail.lastIndexOf('%%EOF');
  if (eof < 0) return containsVideo(b) ? no('video') : no('corrupt');
  if (tail.slice(eof + 5).replace(/[\s\0]/g, '').length > 0) return no('embeddedMedia');
  if (containsVideo(b)) return no('embeddedMedia');
  // Walk the raw file so that objects from earlier incremental saves are inspected as well.
  let pos = 0, plain = '';
  while (pos < b.length) {
    const s = indexOf(b, 'stream', pos);
    if (s < 0) { plain += latin(b.subarray(pos)); break; }
    const before = latin(b.subarray(pos, s));
    plain += before;
    let data = s + 6;
    if (b[data] === 13) data++;
    if (b[data] === 10) data++;
    if (!/>>\s*$/.test(before)) { pos = s + 6; continue; }
    let e = indexOf(b, 'endstream', data);
    if (e < 0) return no('corrupt');
    const dict = unhex(before.slice(Math.max(0, before.lastIndexOf(' obj'))));
    const lenM = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dict);
    if (lenM) { const L = Number(lenM[1]); if (data + L <= b.length && /^\s*endstream/.test(ascii(b, data + L, 14))) e = data + L; }
    const body = b.subarray(data, e);
    const filters = [...(/\/Filter\s*(\[[^\]]*\]|\/\w+)/.exec(dict)?.[1] ?? '').matchAll(/\/(\w+)/g)].map((m) => m[1]!);
    if (filters.some((f) => !PDF_OK_FILTERS.has(f))) return no('encrypted');
    if (/\/Type\s*\/EmbeddedFile/.test(dict)) return no('embeddedMedia');
    if (sniffTimeBased(body) === 'video' && !filters.length) return no('embeddedMedia');
    if (filters[0] === 'FlateDecode' || filters[0] === 'Fl') {
      const inf = inflateCapped(body);
      if (!inf) return no('corrupt');
      if (containsVideo(inf) || (filters.length === 1 && !/\/Subtype\s*\/Image/.test(dict) && sniffTimeBased(inf) === 'video' && inf.length > 512 && u32(inf, 0) > 0x100 && ascii(inf, 4, 4) === 'ftyp')) return no('embeddedMedia');
      if (/\/Type\s*\/ObjStm/.test(dict)) plain += ` ${latin(inf)} `;
    } else if (filters.length && !/\/Subtype\s*\/Image/.test(dict) && !filters.every((f) => /^(ASCII|A85|AHx|LZW|RunLength|RL|Fl)/.test(f))) return no('embeddedMedia');
    else if (/^(ASCII|A85|AHx|LZW|RunLength|RL)/.test(filters[0] ?? '') && /\/Type\s*\/ObjStm/.test(dict)) return no('encrypted');
    pos = e + 9;
  }
  const names = unhex(plain);
  if (/\/Encrypt(?![A-Za-z])/.test(names)) return no('encrypted');
  if (PDF_ACTIVE.test(names)) return no('activeContent');
  return ok('pdf');
}
/* ---------- ZIP based office ---------- */
export interface ZipEntry { name: string; method: number; csize: number; size: number; crc: number; offset: number; flags: number }
export function listZip(b: Uint8Array): ZipEntry[] | null {
  let e = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (l32(b, i) === 0x06054b50) { e = i; break; }
  if (e < 0) return null;
  const n = l16(b, e + 10); let p = l32(b, e + 16);
  const out: ZipEntry[] = [];
  for (let i = 0; i < n; i++) {
    if (p + 46 > b.length || l32(b, p) !== 0x02014b50) return null;
    const nl = l16(b, p + 28), xl = l16(b, p + 30), cl = l16(b, p + 32);
    out.push({ name: new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl)), flags: l16(b, p + 8), method: l16(b, p + 10), crc: l32(b, p + 16), csize: l32(b, p + 20), size: l32(b, p + 24), offset: l32(b, p + 42) });
    p += 46 + nl + xl + cl;
  }
  return out;
}
function inspectZip(b: Uint8Array): Inspection {
  const list = listZip(b);
  if (!list || !list.length) return no('archive');
  const names = new Set(list.map((x) => x.name));
  const kind: Kind | null = !names.has('[Content_Types].xml') ? null : names.has('word/document.xml') ? 'docx' : names.has('xl/workbook.xml') ? 'xlsx' : names.has('ppt/presentation.xml') ? 'pptx' : null;
  if (!kind) return no('archive');
  let total = 0;
  for (const z of list) {
    if (z.flags & 1) return no('encrypted');
    if (/vbaProject|macrosheets|activeX|\.bin$/i.test(z.name) && !/printerSettings/i.test(z.name)) return no('macro');
    if (/embeddings\//i.test(z.name)) return no('embeddedMedia');
    total += z.size;
    if (total > MAX_INFLATE || (z.csize > 0 && z.size / z.csize > 1200)) return no('corrupt');
    if (z.name.endsWith('/')) continue;
    const at = z.offset + 30 + l16(b, z.offset + 26) + l16(b, z.offset + 28);
    let data: Uint8Array;
    try { data = z.method === 0 ? b.subarray(at, at + z.csize) : inflateSync(b.subarray(at, at + z.csize), { out: new Uint8Array(z.size) }); } catch { return no('corrupt'); }
    if (sniffTimeBased(data) || containsVideo(data)) return no('embeddedMedia');
    if (/\/media\//.test(z.name) && !/\.(png|jpe?g|emf|wmf|webp|svg)$/i.test(z.name)) return no('embeddedMedia');
    if (/\/media\/.*\.(png|jpe?g|webp)$/i.test(z.name)) { const r = inspect(data); if (!r.ok) return no('embeddedMedia'); }
    if (/\.rels$/.test(z.name) && /relationships\/(?:video|audio|media|oleObject)|TargetMode="External"[^>]*(?:video|media|attachedTemplate)|attachedTemplate/i.test(latin(data))) return no('embeddedMedia');
  }
  if (containsVideo(b)) return no('embeddedMedia');
  return ok(kind);
}
/* ---------- text and DXF ---------- */
function inspectText(b: Uint8Array): Inspection {
  let s: string;
  try { s = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return no('unknown'); }
   
  if (/[\x00-\x08\x0e-\x1f]/.test(s)) return no('unknown');
  if (/data:(?:video|audio)\//i.test(s) || /[A-Za-z0-9+/]{4000,}/.test(s)) return no('embeddedMedia');
  const h = s.slice(0, 4096).trimStart();
  if (/^(?:<\?xml|<!doctype|<html|<svg|<script)|<script[\s>]/i.test(h)) return no('markup');
  if (/^(?:999\r?\n[^\n]*\r?\n\s*)*0\r?\nSECTION/.test(h)) return /OLE2?FRAME|\bRASTERVIDEO\b|\n\s*310\r?\n/.test(s) ? no('embeddedMedia') : ok('dxf');
  const lines = s.split(/\r?\n/).slice(0, 20).filter(Boolean);
  const commas = lines.map((l) => (l.match(/,/g) ?? []).length);
  return ok(lines.length > 1 && commas[0]! > 0 && commas.every((c) => c === commas[0]) ? 'csv' : 'text');
}

/** The single admission decision. Filename extensions and declared MIME types are never consulted. */
export function inspect(b: Uint8Array): Inspection {
  if (!b.length) return no('empty');
  if (b[0] === 0xff && b[1] === 0xd8) return inspectJpeg(b);
  if (b.length > 8 && u32(b, 0) === 0x89504e47) return inspectPng(b);
  const a4 = ascii(b, 0, 4);
  if (a4 === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return inspectWebp(b);
  if (a4 === 'GIF8') return no('animated');
  if (ascii(b, 4, 4) === 'ftyp') {
    const br = ascii(b, 8, 4), compat = ascii(b, 16, Math.max(0, Math.min(u32(b, 0), 256) - 16));
    if (IMAGE_BRANDS.has(br)) return /hevc|msf1|avis|qt {2}|mp4|isom.*moov/.test(compat) || indexOf(b, 'moov') >= 0 ? no('motionPhoto') : no('needsConversion');
    if (SEQ_BRANDS.has(br)) return no('animated');
  }
  const t = sniffTimeBased(b);
  if (t) return no(t);
  if (indexOf(b.subarray(0, 1024), '%PDF-') >= 0) return inspectPdf(b);
  if (a4 === 'PK\x03\x04') return inspectZip(b);
  if (/^AC10\d\d/.test(ascii(b, 0, 6)) || indexOf(b.subarray(0, 64), 'S\0k\0e\0t\0c\0h\0U\0p') >= 0) return no('unverifiableCad');
  if (u32(b, 0) === 0xd0cf11e0) return no('legacyOffice');
  if (containsVideo(b)) return no('video');
  return inspectText(b);
}

/* ---------- metadata removal for anything that leaves the device as a client copy ---------- */
export function jpegOrientation(b: Uint8Array): number {
  const j = jpegSegments(b);
  for (const s of j?.segs ?? []) {
    if (s.marker !== 0xe1 || ascii(b, s.start + 4, 6) !== 'Exif\0\0') continue;
    const t = s.start + 10, le = ascii(b, t, 2) === 'II';
    const r16 = (o: number) => (le ? l16(b, o) : (b[o]! << 8) | b[o + 1]!), r32 = (o: number) => (le ? l32(b, o) : u32(b, o));
    const ifd = t + r32(t + 4);
    if (ifd + 2 > s.end) return 1;
    for (let k = 0, n = r16(ifd); k < n && ifd + 2 + k * 12 + 12 <= s.end; k++) { const e = ifd + 2 + k * 12; if (r16(e) === 0x0112) { const v = r16(e + 8); return v >= 1 && v <= 8 ? v : 1; } }
  }
  return 1;
}
/** Byte-level metadata strip: no location, camera, author or XMP data. Orientation alone is rewritten so the picture stays upright. */
export function stripMetadata(b: Uint8Array): Uint8Array {
  const r = inspect(b);
  if (!r.ok) throw new Error('Not an admissible still image');
  if (r.kind === 'png') return pngClean(b);
  if (r.kind === 'webp') {
    const c = webpChunks(b)!;
    const parts = c.chunks.filter((x) => x.type !== 'EXIF' && x.type !== 'XMP ').map((x) => { const s = b.slice(x.start, x.end); if (x.type === 'VP8X') s[8]! &= ~0x0c; return s; });
    const body = concat(parts), head = new Uint8Array(12);
    head.set([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80]); new DataView(head.buffer).setUint32(4, body.length + 4, true);
    return concat([head, body]);
  }
  if (r.kind !== 'jpeg') throw new Error('Not a still image');
  const o = jpegOrientation(b), j = jpegSegments(b)!;
  const parts: Uint8Array[] = [b.subarray(0, 2)];
  if (o !== 1) parts.push(new Uint8Array([0xff, 0xe1, 0, 34, 69, 120, 105, 102, 0, 0, 77, 77, 0, 42, 0, 0, 0, 8, 0, 1, 1, 18, 0, 3, 0, 0, 0, 1, 0, o, 0, 0, 0, 0, 0, 0]));
  for (const s of j.segs) {
    const icc = s.marker === 0xe2 && ascii(b, s.start + 4, 11) === 'ICC_PROFILE';
    if ((s.marker >= 0xe1 && s.marker <= 0xef && !icc && s.marker !== 0xee) || s.marker === 0xfe) continue;
    parts.push(b.subarray(s.start, s.end));
  }
  parts.push(new Uint8Array([0xff, 0xd9]));
  return concat(parts);
}
