import type { CutPart, Cutlist, Row } from '../core/schema';
import { add, cmp, mul, rat, type Rat, ratFrom, ratStr, sub, ZERO, decStr } from '../core/rational';
import { parseQuantity } from '../core/units';
import { type Repo, RuleError, type Tx } from './repo';

export const len = (s: string, u: string): Rat => { const p = parseQuantity(s, 'length', u === 'ftin' ? undefined : u); if (!p.ok) throw new RuleError('badLength', { value: s, why: p.error }); return p.value; };
const opt = (s: string, u: string) => (s?.trim() ? len(s, u) : ZERO);
export interface SawSize { finL: Rat; finW: Rat; t: Rat; sawL: Rat; sawW: Rat }
/** Finished size, edging and allowance kept apart. `deduct` cuts the panel smaller so that edging brings it to size. */
export function sawSize(p: CutPart, u: string): SawSize {
  const finL = len(p.length, u), finW = len(p.width, u), t = len(p.thickness, u); const e = p.edges;
  const eL = add(opt(e.w1, 'mm'), opt(e.w2, 'mm')), eW = add(opt(e.l1, 'mm'), opt(e.l2, 'mm')); // edging on the short sides changes the length
  let sawL = add(finL, opt(p.allowL, 'mm')), sawW = add(finW, opt(p.allowW, 'mm'));
  if (p.edgeMode === 'deduct') { sawL = sub(sawL, eL); sawW = sub(sawW, eW); }
  if (cmp(finL, ZERO) <= 0 || cmp(finW, ZERO) <= 0 || cmp(t, ZERO) <= 0 || cmp(sawL, ZERO) <= 0 || cmp(sawW, ZERO) <= 0) throw new RuleError('badLength', { value: p.name });
  return { finL, finW, t, sawL, sawW };
}
export const hasEdging = (p: CutPart) => Object.values(p.edges).some((x) => x.trim());
export const groupKey = (p: CutPart, u: string) => `${decStr(len(p.thickness, u))} mm · ${p.stock} · ${p.finish}`;
export function groupParts(parts: CutPart[], u: string) { const m = new Map<string, CutPart[]>(); for (const p of parts) { const k = groupKey(p, u); m.set(k, [...(m.get(k) ?? []), p]); } return [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([key, parts]) => ({ key, parts })); }
export function issueCutlist(repo: Repo, tx: Tx, id: string, unit: string) {
  const c = repo.get('cutlist', id)!; if (!c.d.parts.length) throw new RuleError('emptyCutlist');
  if (c.d.parts.some(hasEdging) && !c.d.edgeConfirmed) throw new RuleError('confirmEdging');
  const sizes = c.d.parts.map((p) => sawSize(p, unit));
  for (const p of c.d.parts) { if (!Number.isInteger(p.count) || p.count < 1) throw new RuleError('badQuantity'); if (p.measurementRevId) { const m = repo.live('measurementRev', p.measurementRevId); if (!m || m.d.status !== 'final') throw new RuleError('measurementNotFinal', { piece: p.name }); } }
  const prev = repo.get('cutlistRev', c.d.currentRevId);
  const r = tx.create('cutlistRev', { projectId: c.d.projectId, cutlistId: id, no: c.d.no, issuedAt: new Date().toISOString(), snapshot: { title: c.d.title, unit, parts: c.d.parts, offcuts: c.d.offcuts, sizes: sizes.map((s) => ({ l: ratStr(s.sawL), w: ratStr(s.sawW), fl: ratStr(s.finL), fw: ratStr(s.finW), t: ratStr(s.t) })) } });
  if (prev && !prev.d.superseded) tx.update('cutlistRev', prev.id, { superseded: true });
  tx.update('cutlist', id, { no: c.d.no + 1, issuedRevIds: [...c.d.issuedRevIds, r.id], currentRevId: r.id }); return r;
}

/* ---------- sheet layouts ---------- */
export interface Stock { id: string; name: string; length: string; width: string; count: number; trim: string; grain: 'length' | 'width' | 'none' }
export interface Piece { key: string; partId: string; name: string; l: Rat; w: Rat; grain: CutPart['grain']; rotate: boolean }
export interface Placed { key: string; partId: string; name: string; sheet: number; x: string; y: string; l: string; w: string; rotated: boolean }
export interface LayoutResult { group: string; kerf: string; sheets: { stockId: string; name: string; length: string; width: string; trim: string; grain: Stock['grain'] }[]; placed: Placed[]; unplaced: { key: string; name: string; reason: 'tooBig' | 'noStock' }[]; unusedStock: { name: string; count: number }[] }
export function pieces(parts: CutPart[], u: string): Piece[] { return parts.flatMap((p) => { const s = sawSize(p, u); return Array.from({ length: p.count }, (_, i) => ({ key: `${p.id}#${i + 1}`, partId: p.id, name: p.name, l: s.sawL, w: s.sawW, grain: p.grain, rotate: p.rotate })); }); }
/** Which orientations respect the grain. x runs along the sheet length. */
export function orientations(p: Pick<Piece, 'grain' | 'rotate'>, sheet: Stock['grain']): boolean[] {
  if (p.grain === 'none' || sheet === 'none') return p.rotate ? [false, true] : [false];
  return [p.grain !== sheet]; // grain is locked: exactly one orientation is right
}
interface Free { x: Rat; y: Rat; l: Rat; w: Rat }
/** Guillotine first-fit by area. A candidate layout, not an optimum. */
export function nest(group: string, list: Piece[], stocks: Stock[], kerfRaw: string): LayoutResult {
  const kerf = opt(kerfRaw, 'mm'); const sheets: LayoutResult['sheets'] = [], free: Free[][] = [], placed: Placed[] = [], unplaced: LayoutResult['unplaced'] = [], left = stocks.map((s) => ({ s, n: s.count }));
  const usable = (s: Stock) => { const t = mul(opt(s.trim, 'mm'), rat(2)); return { l: sub(len(s.length, 'mm'), t), w: sub(len(s.width, 'mm'), t) }; };
  const area = (p: Piece) => mul(p.l, p.w);
  for (const p of [...list].sort((a, b) => cmp(area(b), area(a)) || (a.key < b.key ? -1 : 1))) {
    const tryIn = (si: number): boolean => {
      let best: { fi: number; rot: boolean; l: Rat; w: Rat; score: Rat } | null = null;
      for (const rot of orientations(p, sheets[si]!.grain)) { const l = rot ? p.w : p.l, w = rot ? p.l : p.w; free[si]!.forEach((f, fi) => { const dl = sub(f.l, l), dw = sub(f.w, w); if (dl.n < 0n || dw.n < 0n) return; const score = cmp(dl, dw) < 0 ? dl : dw; if (!best || cmp(score, best.score) < 0) best = { fi, rot, l, w, score }; }); }
      if (!best) return false;
      const b = best as { fi: number; rot: boolean; l: Rat; w: Rat }, f = free[si]!.splice(b.fi, 1)[0]!;
      placed.push({ key: p.key, partId: p.partId, name: p.name, sheet: si, x: ratStr(f.x), y: ratStr(f.y), l: ratStr(b.l), w: ratStr(b.w), rotated: b.rot });
      const rl = sub(sub(f.l, b.l), kerf), rw = sub(sub(f.w, b.w), kerf), splitL = cmp(rl, rw) > 0;
      const right: Free = { x: add(add(f.x, b.l), kerf), y: f.y, l: rl, w: splitL ? f.w : b.w }, top: Free = { x: f.x, y: add(add(f.y, b.w), kerf), l: splitL ? b.l : f.l, w: rw };
      for (const r of [right, top]) if (r.l.n > 0n && r.w.n > 0n) free[si]!.push(r);
      return true;
    };
    let ok = false; for (let i = 0; i < sheets.length && !ok; i++) ok = tryIn(i);
    if (ok) continue;
    const fits = (s: Stock) => { const u = usable(s); return orientations(p, s.grain).some((r) => cmp(r ? p.w : p.l, u.l) <= 0 && cmp(r ? p.l : p.w, u.w) <= 0); };
    const next = left.filter((x) => x.n > 0 && fits(x.s)).sort((a, b) => cmp(mul(usable(a.s).l, usable(a.s).w), mul(usable(b.s).l, usable(b.s).w)))[0];
    if (!next) { unplaced.push({ key: p.key, name: p.name, reason: stocks.some(fits) ? 'noStock' : 'tooBig' }); continue; }
    next.n--; const t = opt(next.s.trim, 'mm'), u = usable(next.s); sheets.push({ stockId: next.s.id, name: next.s.name, length: ratStr(len(next.s.length, 'mm')), width: ratStr(len(next.s.width, 'mm')), trim: ratStr(t), grain: next.s.grain }); free.push([{ x: t, y: t, l: u.l, w: u.w }]); tryIn(sheets.length - 1);
  }
  return { group, kerf: ratStr(kerf), sheets, placed, unplaced, unusedStock: left.filter((x) => x.n > 0).map((x) => ({ name: x.s.name, count: x.n })) };
}
/** Independent check. It shares no code path with the placement above and is run before release and after any manual move. */
export function validateLayout(r: LayoutResult, list: Piece[]): string[] {
  const bad: string[] = [], seen = new Map<string, number>(), R = ratFrom, kerf = R(r.kerf); const by = new Map(list.map((p) => [p.key, p]));
  for (const p of r.placed) {
    seen.set(p.key, (seen.get(p.key) ?? 0) + 1); const src = by.get(p.key), s = r.sheets[p.sheet];
    if (!src || !s) { bad.push(`unknown:${p.key}`); continue; }
    const wantL = p.rotated ? src.w : src.l, wantW = p.rotated ? src.l : src.w; if (cmp(R(p.l), wantL) || cmp(R(p.w), wantW)) bad.push(`size:${p.key}`);
    if (p.rotated && !src.rotate && (src.grain === 'none' || s.grain === 'none')) bad.push(`rotation:${p.key}`);
    if (src.grain !== 'none' && s.grain !== 'none' && ((src.grain === s.grain) === p.rotated)) bad.push(`grain:${p.key}`);
    const t = R(s.trim), x2 = add(R(p.x), R(p.l)), y2 = add(R(p.y), R(p.w));
    if (cmp(R(p.x), t) < 0 || cmp(R(p.y), t) < 0 || cmp(x2, sub(R(s.length), t)) > 0 || cmp(y2, sub(R(s.width), t)) > 0) bad.push(`outside:${p.key}`);
  }
  for (let i = 0; i < r.placed.length; i++) for (let j = i + 1; j < r.placed.length; j++) {
    const a = r.placed[i]!, b = r.placed[j]!; if (a.sheet !== b.sheet) continue;
    const gap = (p: string, q: string, s: string, u: string) => cmp(add(add(R(p), R(q)), kerf), R(s)) <= 0 || cmp(add(add(R(s), R(u)), kerf), R(p)) <= 0;
    if (!gap(a.x, a.l, b.x, b.l) && !gap(a.y, a.w, b.y, b.w)) bad.push(`overlap:${a.key}:${b.key}`);
  }
  for (const p of list) if (seen.get(p.key) !== 1) bad.push(`${seen.has(p.key) ? 'repeated' : 'missing'}:${p.key}`);
  return bad;
}
export type { Cutlist, Row };
