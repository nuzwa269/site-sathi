import type { StillCodec } from '../media/admit';
import type { Annotation, Shape } from '../core/schema';
import { rotatePoint } from '../media/geometry';
import { type Admitted } from '../media/admit';
import { sha256 } from '../core/hash';
import { stripMetadata } from '../media/scan';
export interface Pic { bytes: Uint8Array; mime: 'image/jpeg' | 'image/png'; width: number; height: number }
export interface Codec extends StillCodec { thumb(a: { bytes: Uint8Array; mime: string }): Promise<{ digest: string; mime: string; bytes: Uint8Array } | null>; flatten(b: Blob, a: Pick<Annotation, 'rotation' | 'shapes' | 'width' | 'height'>, name: string): Promise<Admitted>; /** upright JPEG without any metadata, for documents and client copies */ clean(bytes: Uint8Array, mime: string, max?: number): Promise<Pic>; sideBySide(a: Pic[], labels: string[]): Promise<Pic> }
const u8 = async (b: Blob) => new Uint8Array(await b.arrayBuffer());
const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const out = (c: HTMLCanvasElement, q: number, type = 'image/jpeg') => new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('corrupt'))), type, q));
const bitmap = (b: Blob) => createImageBitmap(b, { imageOrientation: 'from-image' });
const fill = (g: CanvasRenderingContext2D, w: number, h: number) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); };
async function scaled(b: Blob, max: number, q: number): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const im = await bitmap(b); try { const k = Math.min(1, max / Math.max(im.width, im.height)); const c = canvas(im.width * k, im.height * k), g = c.getContext('2d')!; fill(g, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height); return { bytes: await u8(await out(c, q)), width: c.width, height: c.height }; } finally { im.close(); }
}
/** Draws shapes in the coordinates of the upright source, then applies the same rotation as the picture. */
export function paint(g: CanvasRenderingContext2D, shapes: Shape[], a: Pick<Annotation, 'rotation' | 'width' | 'height'>, k: number) {
  const P = (p: [number, number]) => { const [x, y] = rotatePoint(p, a.rotation, a.width, a.height); return [x * k, y * k] as [number, number]; };
  for (const s of shapes) {
    const p = s.pts.map(P), w = s.w * k, fs = Math.max(12, s.w * 6 * k); if (!p.length) continue; g.strokeStyle = g.fillStyle = s.color; g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; const [a0, b0] = [p[0]!, p[p.length - 1]!];
    const line = (m: [number, number], n: [number, number]) => { g.beginPath(); g.moveTo(...m); g.lineTo(...n); g.stroke(); };
    const head = (m: [number, number], n: [number, number]) => { const t = Math.atan2(n[1] - m[1], n[0] - m[0]), l = Math.max(10, w * 4); for (const d of [2.6, -2.6]) line(n, [n[0] + l * Math.cos(t + d), n[1] + l * Math.sin(t + d)]); };
    const label = (t: string, x: number, y: number) => { g.font = `700 ${fs}px 'Noto Sans','Noto Nastaliq Urdu',sans-serif`; const tw = g.measureText(t).width; g.save(); g.fillStyle = 'rgba(255,255,255,.88)'; g.fillRect(x - 4, y - fs, tw + 8, fs * 1.4); g.restore(); g.fillStyle = s.color; g.fillText(t, x, y); };
    if (s.t === 'free') { g.beginPath(); g.moveTo(...a0); for (const q of p) g.lineTo(...q); g.stroke(); }
    else if (s.t === 'line') line(a0, b0); else if (s.t === 'arrow') { line(a0, b0); head(a0, b0); }
    else if (s.t === 'rect') g.strokeRect(Math.min(a0[0], b0[0]), Math.min(a0[1], b0[1]), Math.abs(b0[0] - a0[0]), Math.abs(b0[1] - a0[1]));
    else if (s.t === 'circle') { g.beginPath(); g.ellipse((a0[0] + b0[0]) / 2, (a0[1] + b0[1]) / 2, Math.abs(b0[0] - a0[0]) / 2, Math.abs(b0[1] - a0[1]) / 2, 0, 0, 7); g.stroke(); }
    else if (s.t === 'dim') { line(a0, b0); head(a0, b0); head(b0, a0); if (s.text) label(s.text, (a0[0] + b0[0]) / 2, (a0[1] + b0[1]) / 2 - 6); }
    else if (s.t === 'marker') { g.beginPath(); g.arc(a0[0], a0[1], fs * 0.8, 0, 7); g.fill(); g.fillStyle = '#fff'; g.font = `700 ${fs}px 'Noto Sans',sans-serif`; g.textAlign = 'center'; g.fillText(String(s.n ?? 1), a0[0], a0[1] + fs * 0.36); g.textAlign = 'start'; if (s.text) { label(s.text, a0[0] + fs, a0[1] + fs * 0.4); } }
    else if (s.t === 'label' && s.text) label(s.text, a0[0], a0[1]);
  }
}
export const browserCodec: Codec = {
  async size(b) { const im = await bitmap(b); const r = { width: im.width, height: im.height }; im.close(); return r; },
  async toJpeg(b) { return (await scaled(b, 8000, 0.92)).bytes; },
  async thumb(a) { try { const r = await scaled(new Blob([a.bytes as Uint8Array<ArrayBuffer>], { type: a.mime }), 480, 0.72); return { digest: `sha_${await sha256(r.bytes)}`, mime: 'image/jpeg', bytes: r.bytes }; } catch { return null; } },
  async flatten(b, a, name) {
    const im = await bitmap(b); try {
      const turn = a.rotation % 180 !== 0, k = Math.min(1, 4000 / Math.max(a.width, a.height)); const c = canvas((turn ? a.height : a.width) * k, (turn ? a.width : a.height) * k), g = c.getContext('2d')!; fill(g, c.width, c.height);
      g.save(); g.translate(c.width / 2, c.height / 2); g.rotate((a.rotation * Math.PI) / 180); g.drawImage(im, (-a.width * k) / 2, (-a.height * k) / 2, a.width * k, a.height * k); g.restore(); paint(g, a.shapes, a, k);
      const bytes = await u8(await out(c, 0.9)); return { digest: `sha_${await sha256(bytes)}`, bytes, mime: 'image/jpeg', kind: 'jpeg', size: bytes.length, image: true, ext: 'jpg', name, stillOnly: false, width: c.width, height: c.height };
    } finally { im.close(); }
  },
  async clean(bytes, mime, max = 1600) { const r = await scaled(new Blob([stripMetadata(bytes) as Uint8Array<ArrayBuffer>], { type: mime }), max, 0.86); return { ...r, mime: 'image/jpeg' }; },
  async sideBySide(pics, labels) {
    const h = 900, ims = await Promise.all(pics.map((p) => bitmap(new Blob([p.bytes as Uint8Array<ArrayBuffer>], { type: p.mime })))); const ws = ims.map((i) => (i.width * h) / i.height); const c = canvas(ws.reduce((a, b) => a + b, 0) + 12 * (ims.length - 1), h + 60), g = c.getContext('2d')!; fill(g, c.width, c.height); let x = 0;
    ims.forEach((im, i) => { g.drawImage(im, x, 0, ws[i]!, h); g.fillStyle = '#111'; g.font = "700 30px 'Noto Sans','Noto Nastaliq Urdu',sans-serif"; g.fillText(labels[i] ?? '', x + 8, h + 42); x += ws[i]! + 12; im.close(); }); return { bytes: await u8(await out(c, 0.88)), mime: 'image/jpeg', width: c.width, height: c.height };
  },
};
