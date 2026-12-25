import { PDFDocument, type PDFFont, PDFHexString, PDFName, PDFOperator, type PDFPage, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import bidiFactory from 'bidi-js';
import { type Block, type Doc, docText } from './model';
const bidi = bidiFactory();
export interface Fonts { sans: Uint8Array; sansBold: Uint8Array; urdu: Uint8Array; urduBold: Uint8Array }
interface KFont { unitsPerEm: number; hasGlyphForCodePoint(c: number): boolean; layout(s: string): { glyphs: { id: number }[]; positions: { xAdvance: number; xOffset: number; yOffset: number }[] } }
interface Face { k: KFont; pdf: PDFFont | null; bytes: Uint8Array }
type Style = 'n' | 'b';
const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFE]/;
// eslint-disable-next-line no-misleading-character-class -- single joiners are meant here
const IGNORABLE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\uFE0F\u00AD]/g;
const parsed = new WeakMap<Uint8Array, KFont>();
type AnchorFn = (mark: { markAnchor: unknown }, base: unknown, i: number) => void;
/** The font library assumes that every mark class has an anchor. OpenType allows none, and then the mark simply is not attached. */
function tolerateMissingAnchors(f: KFont) {
  const g = (f as unknown as { _layoutEngine?: { engine?: { GPOSProcessor?: { applyAnchor: AnchorFn } } } })._layoutEngine?.engine?.GPOSProcessor;
  if (g) { const orig = g.applyAnchor; g.applyAnchor = function (this: unknown, m, b, i) { if (b && m.markAnchor) orig.call(this, m, b, i); }; }
}
const kit = (b: Uint8Array): KFont => { let f = parsed.get(b); if (!f) { f = (fontkit as unknown as { create(b: Uint8Array): KFont }).create(b); tolerateMissingAnchors(f); parsed.set(b, f); } return f; };
/** Characters that neither embedded font can draw. Shown to the operator before a PDF is made. */
export function unsupported(d: Doc, f: Fonts): string[] {
  const s = kit(f.sans), u = kit(f.urdu), bad = new Set<string>();
  for (const c of docText(d).replace(IGNORABLE, '')) { const p = c.codePointAt(0)!; if (p > 32 && !s.hasGlyphForCodePoint(p) && !u.hasGlyphForCodePoint(p)) bad.add(c); }
  return [...bad];
}
interface Run { text: string; face: 'sans' | 'urdu'; level: number }
interface Line { runs: Run[]; width: number; urdu: boolean }

export class Shaper {
  faces: Record<'sans' | 'urdu', Record<Style, Face>>; #w = new Map<string, number>();
  constructor(f: Fonts) { const mk = (b: Uint8Array): Face => ({ k: kit(b), pdf: null, bytes: b }); this.faces = { sans: { n: mk(f.sans), b: mk(f.sansBold) }, urdu: { n: mk(f.urdu), b: mk(f.urduBold) } }; }
  /** Font runs in logical order. Neutral characters stay with their neighbours where the font has them. */
  runs(text: string, base: 'ltr' | 'rtl' | 'auto'): { runs: Run[]; rtl: boolean } {
    const t = text.replace(/\t/g, '    '); if (!t) return { runs: [], rtl: base === 'rtl' };
    const e = bidi.getEmbeddingLevels(t, base), out: Run[] = []; const S = this.faces.sans.n.k, U = this.faces.urdu.n.k; let i = 0;
    for (const c of t) {
      const lv = e.levels[i]!; i += c.length; if (c.replace(IGNORABLE, '') === '') continue; const p = c.codePointAt(0)!, last = out[out.length - 1];
      const face = ARABIC.test(c) && U.hasGlyphForCodePoint(p) ? 'urdu' : p === 32 && last ? last.face : S.hasGlyphForCodePoint(p) ? 'sans' : U.hasGlyphForCodePoint(p) ? 'urdu' : 'sans';
      if (last && last.face === face && last.level === lv) last.text += c; else out.push({ text: c, face, level: lv });
    }
    return { runs: out, rtl: (e.paragraphs[0]?.level ?? 0) % 2 === 1 };
  }
  /** Even-level runs read left to right. Odd-level runs without Arabic letters are mirrored by hand; the font shapes the rest. */
  visual(r: Run): string { if (r.level % 2 === 0 || ARABIC.test(r.text)) return r.text; return [...r.text].reverse().map((c) => bidi.getMirroredCharacter(c) ?? c).join(''); }
  width(text: string, size: number, st: Style): number {
    const k = `${st}${text}`; let w = this.#w.get(k); if (w === undefined) { w = 0; for (const r of this.runs(text, 'auto').runs) { const f = this.faces[r.face][st].k; w += f.layout(this.visual(r)).positions.reduce((n, p) => n + p.xAdvance, 0) / f.unitsPerEm; } this.#w.set(k, w); }
    return w * size;
  }
  wrap(text: string, max: number, size: number, st: Style, base: 'ltr' | 'rtl' | 'auto'): { lines: Line[]; rtl: boolean } {
    const lines: Line[] = []; let any = base === 'rtl';
    text.split(/\r?\n/).forEach((para, pi) => {
      const dir = this.runs(para, base).rtl; if (pi === 0) any = dir; let cur = '';
      const flush = (s: string) => { const v = s.replace(/\s+$/, ''); const r = this.runs(v, dir ? 'rtl' : 'ltr').runs; const hi = Math.max(0, ...r.map((x) => x.level)); for (let l = hi; l >= 1; l--) for (let i = 0; i < r.length;) { if (r[i]!.level < l) { i++; continue; } let j = i; while (j < r.length && r[j]!.level >= l) j++; r.splice(i, j - i, ...r.slice(i, j).reverse()); i = j; } lines.push({ runs: r, width: this.width(v, size, st), urdu: r.some((x) => x.face === 'urdu') }); };
      for (const w of para.split(/(?<=\s)/)) {
        if (cur && this.width((cur + w).trimEnd(), size, st) > max) { flush(cur); cur = ''; }
        if (this.width(w.trimEnd(), size, st) > max) { let part = cur; for (const c of w) { if (part && this.width(part + c, size, st) > max) { flush(part); part = ''; } part += c; } cur = part; } else cur += w;
      }
      flush(cur);
    });
    return { lines, rtl: any };
  }
}
const lh = (l: { urdu: boolean }, size: number) => size * (l.urdu ? 2.15 : 1.42);
const INK = rgb(0.1, 0.12, 0.15), MUTED = rgb(0.38, 0.41, 0.46), RULE = rgb(0.8, 0.82, 0.85), HEAD = rgb(0.93, 0.945, 0.96), WARN = rgb(0.72, 0.2, 0.08);

export async function renderPdf(d: Doc, fonts: Fonts): Promise<Uint8Array> {
  const pdf = await PDFDocument.create(); pdf.registerFontkit(fontkit); pdf.setTitle(d.title); pdf.setCreator('Site Sathi'); pdf.setProducer('Site Sathi');
  const sh = new Shaper(fonts); const [W, H] = d.landscape ? [841.89, 595.28] : [595.28, 841.89]; const M = 42, CW = W - M * 2, rtl = d.lang === 'ur';
  // Full embedding: shaped Urdu glyphs are addressed by id, and subsetting would renumber them.
  for (const f of ['sans', 'urdu'] as const) for (const s of ['n', 'b'] as const) { const t = docText(d); if (f === 'urdu' && !ARABIC.test(t) && !rtl) continue; sh.faces[f][s].pdf = await pdf.embedFont(sh.faces[f][s].bytes, { subset: false }); }
  const keys = new Map<PDFPage, Map<PDFFont, PDFName>>(); let page!: PDFPage, y = 0; const pages: PDFPage[] = [];
  const next = () => { page = pdf.addPage([W, H]); pages.push(page); y = H - M; };
  const room = (h: number) => { if (y - h < M + 22) next(); };
  const fontKey = (pg: PDFPage, f: PDFFont) => { let m = keys.get(pg); if (!m) keys.set(pg, (m = new Map())); let k = m.get(f); if (!k) { k = pg.node.newFontDictionary('F', f.ref); m.set(f, k); } return k; };
  const drawLine = (l: Line, x: number, base: number, size: number, st: Style, color = INK, pg = page) => {
    const ops = [PDFOperator.of('BT' as never), PDFOperator.of('rg' as never, [color.red, color.green, color.blue].map((n) => n.toFixed(3)) as never)]; let cx = x;
    for (const r of l.runs) {
      const face = sh.faces[r.face][st], s = size / face.k.unitsPerEm, run = face.k.layout(sh.visual(r)); ops.push(PDFOperator.of('Tf' as never, [fontKey(pg, face.pdf!), size.toFixed(2)] as never));
      (face.pdf as unknown as { modified: boolean }).modified = true;
      run.glyphs.forEach((g, i) => { const p = run.positions[i]!; ops.push(PDFOperator.of('Tm' as never, ['1', '0', '0', '1', (cx + p.xOffset * s).toFixed(3), (base + p.yOffset * s).toFixed(3)] as never), PDFOperator.of('Tj' as never, [PDFHexString.of(g.id.toString(16).padStart(4, '0'))] as never)); cx += p.xAdvance * s; });
    }
    ops.push(PDFOperator.of('ET' as never)); pg.pushOperators(...ops);
  };
  type A = 'start' | 'end' | 'center';
  const place = (l: Line, x: number, w: number, a: A, r: boolean) => (a === 'center' ? x + (w - l.width) / 2 : (a === 'end') !== r ? x + w - l.width : x);
  const text = (s: string, x: number, w: number, size: number, st: Style = 'n', o: { color?: typeof INK; align?: A; gap?: number } = {}) => { for (const l of sh.wrap(s, w, size, st, 'auto').lines) { const h = lh(l, size); room(h); drawLine(l, place(l, x, w, o.align ?? 'start', rtl), y - h * (l.urdu ? 0.62 : 0.76), size, st, o.color); y -= h; } y -= o.gap ?? 0; };
  const image = async (b: Uint8Array, m: string) => (m === 'image/png' ? pdf.embedPng(b) : pdf.embedJpg(b));
  next();
  const top = y; if (d.logo) { const im = await image(d.logo.bytes, d.logo.mime), k = Math.min(110 / d.logo.width, 46 / d.logo.height); page.drawImage(im, { x: rtl ? M : W - M - d.logo.width * k, y: top - d.logo.height * k, width: d.logo.width * k, height: d.logo.height * k }); }
  const hw = d.logo ? CW - 125 : CW, hx = d.logo && rtl ? M + 125 : M;
  d.head.filter(Boolean).forEach((h, i) => text(h, hx, hw, i ? 8.5 : 11, i ? 'n' : 'b', { color: i ? MUTED : INK }));
  if (d.logo) y = Math.min(y, top - 50); if (d.head.length) { y -= 4; page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.8, color: RULE }); y -= 10; }
  text(d.title, M, CW, 17, 'b', { gap: 1 }); if (d.subtitle) text(d.subtitle, M, CW, 9.5, 'n', { color: MUTED }); y -= 8;
  const block = async (b: Block): Promise<void> => {
    switch (b.t) {
      case 'h': room(40); y -= 6; text(b.text, M, CW, 12, 'b', { gap: 3 }); return;
      case 'p': text(b.text, M, CW, 9.5, 'n', { color: b.muted ? MUTED : INK, gap: 5 }); return;
      case 'banner': { const ls = sh.wrap(b.text, CW - 20, 10, 'b', 'auto').lines, h = ls.reduce((n, l) => n + lh(l, 10), 12); room(h + 8); page.drawRectangle({ x: M, y: y - h, width: CW, height: h, borderColor: WARN, borderWidth: 1.2 }); let yy = y - 6; for (const l of ls) { const q = lh(l, 10); drawLine(l, place(l, M + 10, CW - 20, 'start', rtl), yy - q * (l.urdu ? 0.62 : 0.76), 10, 'b', WARN); yy -= q; } y -= h + 10; return; }
      case 'kv': case 'table': {
        const cols = b.t === 'kv' ? [{ label: '', w: 32, align: 'start' as A }, { label: '', w: 68, align: 'start' as A }] : b.cols, tw = cols.reduce((n, c) => n + c.w, 0), ws = cols.map((c) => (c.w / tw) * CW), size = 8.8, pad = 4;
        const xs: number[] = []; let x = rtl ? M + CW : M; for (const w of ws) { if (rtl) { x -= w; xs.push(x); } else { xs.push(x); x += w; } }
        const row = (cells: string[], st: Style | 'kv', fill: boolean) => {
          const cs = cells.map((c, i) => sh.wrap(c, ws[i]! - pad * 2, size, st === 'kv' ? (i ? 'n' : 'b') : st, 'auto').lines), hs = cs.map((ls) => ls.reduce((n, l) => n + lh(l, size), 0)), h = Math.max(...hs) + pad * 2 - 1;
          if (y - h < M + 22) { next(); if (st !== 'b' && b.t === 'table') row(b.cols.map((c) => c.label), 'b', true); }
          if (fill) page.drawRectangle({ x: M, y: y - h, width: CW, height: h, color: HEAD });
          cs.forEach((ls, i) => { let yy = y - pad; for (const l of ls) { const q = lh(l, size); drawLine(l, place(l, xs[i]! + pad, ws[i]! - pad * 2, (cols[i]!.align ?? 'start') as A, rtl), yy - q * (l.urdu ? 0.62 : 0.76), size, st === 'kv' ? (i ? 'n' : 'b') : st); yy -= q; } });
          y -= h; page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.5, color: RULE });
        };
        if (b.t === 'kv') { for (const r of b.rows) row(r, 'kv', false); y -= 8; return; }
        room(50); row(b.cols.map((c) => c.label), 'b', true); for (const r of b.rows) row(r, 'n', false);
        for (const [k, v] of b.foot ?? []) { const last = b.foot![b.foot!.length - 1]![0] === k; const st: Style = last ? 'b' : 'n'; room(20); const lk = sh.wrap(k, CW * 0.5, 9.5, st, 'auto').lines[0]!, lv = sh.wrap(v, CW * 0.3, 9.5, st, 'auto').lines[0]!; const h = Math.max(lh(lk, 9.5), lh(lv, 9.5)) + 2, bl = y - h * (lk.urdu || lv.urdu ? 0.62 : 0.76); drawLine(lk, place(lk, rtl ? M + CW * 0.31 : M + CW * 0.18, CW * 0.5, 'end', rtl), bl, 9.5, st); drawLine(lv, place(lv, rtl ? M : M + CW * 0.7, CW * 0.3 - pad, 'end', rtl), bl, 9.5, st); y -= h; }
        y -= 10; return;
      }
      case 'img': { const k = Math.min(CW / b.width, (b.maxH ?? 420) / b.height, 1.5), w = b.width * k, h = b.height * k; room(h + 20); page.drawImage(await image(b.bytes, b.mime), { x: M + (CW - w) / 2, y: y - h, width: w, height: h }); y -= h + 4; if (b.caption) text(b.caption, M, CW, 8.5, 'n', { color: MUTED, align: 'center' }); y -= 6; return; }
      case 'imgs': { const cw = (CW - 12) / 2; for (let i = 0; i < b.items.length; i += 2) { const pair = b.items.slice(i, i + 2); const hs = pair.map((p) => p.height * Math.min(cw / p.width, 210 / p.height)); const h = Math.max(...hs); room(h + 30); const y0 = y; let low = y0; for (let j = 0; j < pair.length; j++) { const p = pair[j]!, k = Math.min(cw / p.width, 210 / p.height), x = M + (rtl ? 1 - j : j) * (cw + 12); page.drawImage(await image(p.bytes, p.mime), { x: x + (cw - p.width * k) / 2, y: y0 - hs[j]!, width: p.width * k, height: hs[j]! }); y = y0 - h - 3; const pg = page; text(p.caption, x, cw, 8.5, 'n', { color: MUTED, align: 'center' }); if (pg === page) low = Math.min(low, y); else low = y; } y = low - 8; } return; }
      case 'svg': { const k = Math.min(CW / b.w, 260 / b.h), h = b.h * k; room(h + 24); page.drawRectangle({ x: M, y: y - h, width: b.w * k, height: h, borderColor: INK, borderWidth: 1 }); for (const r of b.rects) { page.drawRectangle({ x: M + r.x * k, y: y - (r.y + r.h) * k, width: r.w * k, height: r.h * k, borderColor: INK, borderWidth: 0.6, ...(r.fill ? { color: HEAD } : {}) }); const l = sh.wrap(r.label, Math.max(12, r.w * k - 4), 6.5, 'n', 'auto').lines[0]!; if (l.width < r.w * k && r.h * k > 10) drawLine(l, M + r.x * k + 2, y - r.y * k - 8, 6.5, 'n'); } y -= h + 3; text(b.caption, M, CW, 8.5, 'n', { color: MUTED, gap: 8 }); return; }
      case 'sign': { room(64); y -= 38; const w = (CW - 20 * (b.labels.length - 1)) / b.labels.length; const y0 = y; b.labels.forEach((s, i) => { const x = M + (rtl ? b.labels.length - 1 - i : i) * (w + 20); y = y0; page.drawLine({ start: { x, y }, end: { x: x + w, y }, thickness: 0.8, color: INK }); y -= 3; text(s, x, w, 8.5, 'n', { color: MUTED }); }); y -= 8; }
    }
  };
  for (const b of d.blocks) await block(b);
  pages.forEach((p, i) => { const l = sh.wrap(`${d.foot ? `${d.foot} · ` : ''}${d.page(i + 1, pages.length)}`, CW, 8, 'n', 'auto').lines[0]!; drawLine(l, place(l, M, CW, 'start', rtl), M - 12, 8, 'n', MUTED, p); });
  return pdf.save({ useObjectStreams: false });
}
