import { add, ceil, cmp, decStr, div, mul, ONE, parseDec, rat, type Rat, ratFrom, ratStr, sub, sum, ZERO } from '../core/rational';
import { convert, type Dim, type LocalScale, parseNumber, parseQuantity, unit } from '../core/units';

/** Raise a tool's version whenever its formula changes. It is saved with every estimate. */
export const FORMULA = 1;
export type FieldType = 'length' | 'area' | 'number' | 'count' | 'percent' | 'text' | 'check' | 'select';
export interface Field { key: string; label: string; type: FieldType; hint?: string; options?: { key: string; label: string }[]; optional?: boolean; init?: string }
export interface Group { key: string; label: string; add: string; fields: Field[]; min?: number }
export interface Tool { key: string; label: string; about: string; fields: Field[]; groups: Group[] }
export type RowIn = Record<string, string>;
export interface Inputs { fields: RowIn; groups: Record<string, RowIn[]>; lengthUnit: string; areaUnit: string; scale?: LocalScale }
export interface ResultLine { label: string; name?: string; qty: string; unit: string; purchase?: { count: string; unit: string }; lowerBound?: boolean }
export interface Step { label: string; name?: string; expr: string; value: string }
export interface Result { lines: ResultLine[]; steps: Step[] }
export class CalcError extends Error { constructor(public code: string, public field = '', public detail = '') { super(code); this.name = 'CalcError'; } }

const face: Field[] = [{ key: 'name', label: 'Face', type: 'text', optional: true }, { key: 'l', label: 'Length', type: 'length' }, { key: 'w', label: 'Height or width', type: 'length' }, { key: 'n', label: 'Count', type: 'count', init: '1' }];
const faces: Group = { key: 'faces', label: 'Measured faces', add: 'Add face', fields: face };
const cuts: Group = { key: 'openings', label: 'Openings and deductions', add: 'Add deduction', fields: [{ key: 'name', label: 'Opening', type: 'text', optional: true }, ...face.slice(1)] };
const areaIn: Field = { key: 'area', label: 'Area, if already known', type: 'area', optional: true, hint: 'Leave empty to use the measured faces below.' };
const overlap: Field = { key: 'noOverlap', label: 'I checked that the deductions do not overlap', type: 'check' };
const waste: Field = { key: 'waste', label: 'Waste %', type: 'percent' };
export const TOOLS: Tool[] = [
  { key: 'area', label: 'Area, flooring and plaster', about: 'Measured faces minus openings. Use one worksheet for each finish and thickness.', fields: [areaIn, { key: 'thickness', label: 'Thickness', type: 'length', optional: true }, overlap], groups: [faces, cuts] },
  { key: 'tile', label: 'Tile', about: 'Net area with waste, divided by the coverage of one box and rounded up.', fields: [areaIn, waste, { key: 'cover', label: 'Coverage per box', type: 'area' }, { key: 'extra', label: 'Extra boxes for layout', type: 'count', init: '0' }, overlap], groups: [faces, cuts] },
  { key: 'paint', label: 'Paint', about: 'Net area × coats ÷ stated coverage, then waste and packs. Primer is separate.', fields: [areaIn, { key: 'coats', label: 'Coats', type: 'count' }, { key: 'cover', label: 'Coverage per litre, one coat', type: 'area' }, waste, { key: 'pack', label: 'Pack size in litres', type: 'number' }, { key: 'pCoats', label: 'Primer coats', type: 'count', init: '0' }, { key: 'pCover', label: 'Primer coverage per litre', type: 'area', optional: true }, { key: 'pPack', label: 'Primer pack in litres', type: 'number', optional: true }, overlap], groups: [faces, cuts] },
  { key: 'volume', label: 'Excavation and concrete', about: 'Entered volumes. Excavation, ordered concrete and compacted fill stay separate.', fields: [{ ...waste, label: 'Waste % on ordered concrete' }], groups: [{ key: 'pours', label: 'Volumes', add: 'Add volume', min: 1, fields: [{ key: 'kind', label: 'Kind', type: 'select', options: [{ key: 'excavation', label: 'Excavation' }, { key: 'concrete', label: 'Ordered concrete' }, { key: 'compacted', label: 'Compacted fill' }] }, { key: 'name', label: 'Element', type: 'text', optional: true }, { key: 'l', label: 'Length', type: 'length' }, { key: 'w', label: 'Width', type: 'length' }, { key: 'd', label: 'Depth', type: 'length' }, { key: 'n', label: 'Count', type: 'count', init: '1' }] }] },
  { key: 'yield', label: 'Bricks, cement, sand and aggregate', about: 'Your verified yields applied to measured work. An empty yield stops the estimate.', fields: [areaIn, { key: 'basis', label: 'Measured as', type: 'select', options: [{ key: 'area', label: 'Area' }, { key: 'volume', label: 'Volume' }] }, { key: 'thickness', label: 'Thickness', type: 'length', optional: true, hint: 'Needed when measured as volume.' }, { key: 'per', label: 'Yields are given per', type: 'select', options: [{ key: 'm', label: 'm² or m³' }, { key: 'ft', label: 'ft² or ft³' }, { key: '100ft', label: '100 ft² or 100 ft³' }] }, { key: 'yieldSource', label: 'Source of the yields', type: 'text' }, overlap], groups: [faces, cuts, { key: 'items', label: 'Materials', add: 'Add material', min: 1, fields: [{ key: 'name', label: 'Material', type: 'text' }, { key: 'yield', label: 'Quantity per unit of work', type: 'number' }, { key: 'unit', label: 'Unit', type: 'text' }, { key: 'waste', label: 'Waste %', type: 'percent', init: '0' }, { key: 'pack', label: 'Pack size', type: 'number', init: '1' }] }] },
  { key: 'steel', label: 'Steel', about: 'Scheduled lengths × count × approved mass. Reinforcement is never designed here.', fields: [waste, { key: 'massSource', label: 'Source of the mass values', type: 'text' }], groups: [{ key: 'bars', label: 'Bar schedule', add: 'Add bar', min: 1, fields: [{ key: 'name', label: 'Mark', type: 'text' }, { key: 'l', label: 'Length', type: 'length' }, { key: 'n', label: 'Count', type: 'count' }, { key: 'mass', label: 'Mass in kg per metre', type: 'number' }] }] },
  { key: 'timber', label: 'Timber, doors and boards', about: 'Solid volume and face area shown separately.', fields: [waste], groups: [{ key: 'parts', label: 'Pieces', add: 'Add piece', min: 1, fields: [{ key: 'name', label: 'Piece', type: 'text' }, { key: 'l', label: 'Length', type: 'length' }, { key: 'w', label: 'Width', type: 'length' }, { key: 't', label: 'Thickness', type: 'length' }, { key: 'n', label: 'Count', type: 'count' }] }] },
  { key: 'fabric', label: 'Fabric, foam and upholstery', about: 'Pieces laid across the usable roll width with seams and pattern repeat.', fields: [{ key: 'roll', label: 'Usable roll width', type: 'length' }, { key: 'repeat', label: 'Pattern repeat', type: 'length', optional: true }, { key: 'seam', label: 'Seam allowance on each side', type: 'length', init: '0 mm' }, waste], groups: [{ key: 'pieces', label: 'Pieces', add: 'Add piece', min: 1, fields: [{ key: 'name', label: 'Piece', type: 'text' }, { key: 'l', label: 'Length', type: 'length' }, { key: 'w', label: 'Width', type: 'length' }, { key: 'n', label: 'Count', type: 'count' }, { key: 'dir', label: 'Pattern direction', type: 'select', options: [{ key: 'fixed', label: 'Along the length' }, { key: 'free', label: 'May be turned' }] }] }] },
  { key: 'cabinet', label: 'Cabinet, kitchen and polish', about: 'Exposed faces, edging, fittings and labour. Running length and area stay separate.', fields: [waste], groups: [{ key: 'parts', label: 'Parts and exposed faces', add: 'Add part', min: 1, fields: [{ key: 'name', label: 'Part', type: 'text' }, { key: 'l', label: 'Length', type: 'length' }, { key: 'w', label: 'Width', type: 'length' }, { key: 'faces', label: 'Exposed faces', type: 'count' }, { key: 'n', label: 'Count', type: 'count' }] }, { key: 'edges', label: 'Edging and running lengths', add: 'Add length', fields: [{ key: 'name', label: 'Item', type: 'text' }, { key: 'l', label: 'Length', type: 'length' }, { key: 'n', label: 'Count', type: 'count' }] }, { key: 'fittings', label: 'Fittings and labour', add: 'Add fitting or labour', fields: [{ key: 'name', label: 'Item', type: 'text' }, { key: 'n', label: 'Quantity', type: 'number' }, { key: 'unit', label: 'Unit or rate basis', type: 'text' }] }] },
];
export const tool = (key: string) => { const t = TOOLS.find((x) => x.key === key); if (!t) throw new Error(key); return t; };
export function emptyInputs(t: Tool, lengthUnit: string, areaUnit: string): Inputs {
  const init = (fs: Field[]) => Object.fromEntries(fs.map((f) => [f.key, f.init ?? (f.type === 'select' ? f.options![0]!.key : '')]));
  return { fields: init(t.fields), groups: Object.fromEntries(t.groups.map((g) => [g.key, g.min ? [init(g.fields)] : []])), lengthUnit, areaUnit };
}
const show = (v: Rat, u: string) => `${decStr(convert(v, u), 4)} ${unit(u).label}`;

export function compute(key: string, inp: Inputs): Result {
  const t = tool(key), steps: Step[] = [], lines: ResultLine[] = [];
  const defs = (g?: string) => (g ? t.groups.find((x) => x.key === g)!.fields : t.fields);
  const get = (src: RowIn, f: Field, where: string): Rat | null => {
    const raw = (src[f.key] ?? '').trim();
    if (!raw) { if (f.optional) return null; throw new CalcError('missing', where, f.label); }
    if (f.type === 'length' || f.type === 'area') { const p = parseQuantity(raw, f.type as Dim, f.type === 'length' ? (inp.lengthUnit === 'ftin' ? undefined : inp.lengthUnit) : inp.areaUnit, inp.scale); if (!p.ok) throw new CalcError(p.error, where, f.label); return p.value; }
    const p = parseNumber(f.type === 'percent' ? raw.replace(/%$/, '') : raw); if (!p.ok) throw new CalcError(p.error, where, f.label);
    if (f.type === 'count' && p.value.d !== 1n) throw new CalcError('wholeNumber', where, f.label);
    return p.value;
  };
  const F = (k: string) => get(inp.fields, defs().find((f) => f.key === k)!, k);
  const G = (g: string) => (inp.groups[g] ?? []).map((r, i) => ({ r, name: r.name?.trim() || `${i + 1}`, v: (k: string) => get(r, defs(g).find((f) => f.key === k)!, `${g}.${i}.${k}`)! }));
  const need = (k: string) => { const v = F(k); if (!v) throw new CalcError('missing', k, defs().find((f) => f.key === k)!.label); return v; };
  const pos = (v: Rat, k: string) => { if (cmp(v, ZERO) <= 0) throw new CalcError('mustBePositive', k); return v; };
  const factor = () => add(ONE, div(F('waste') ?? ZERO, rat(100)));
  const pct = () => `${decStr(F('waste') ?? ZERO)}%`;
  const A = inp.areaUnit, L = inp.lengthUnit === 'ftin' ? 'ft' : inp.lengthUnit;
  const netArea = (): Rat => {
    const typed = t.fields.some((f) => f.key === 'area') ? F('area') : null; const fs = G('faces');
    if (typed && fs.length) throw new CalcError('areaTwice', 'area');
    if (!typed && !fs.length) throw new CalcError('noFaces', 'faces');
    const gross = typed ?? sum(fs.map((f) => { const a = mul(mul(f.v('l'), f.v('w')), f.v('n')); steps.push({ label: 'Face', name: f.name, expr: `${show(f.v('l'), L)} × ${show(f.v('w'), L)} × ${f.v('n').n}`, value: show(a, A) }); return a; }));
    if (typed) steps.push({ label: 'Area entered', expr: inp.fields.area!.trim(), value: show(gross, A) });
    const cs = G('openings');
    if (cs.length && inp.fields.noOverlap !== 'yes') throw new CalcError('confirmOverlap', 'noOverlap');
    const ded = sum(cs.map((c) => { const a = mul(mul(c.v('l'), c.v('w')), c.v('n')); steps.push({ label: 'Deduction', name: c.name, expr: `${show(c.v('l'), L)} × ${show(c.v('w'), L)} × ${c.v('n').n}`, value: `− ${show(a, A)}` }); return a; }));
    const net = sub(gross, ded); if (cmp(net, ZERO) < 0) throw new CalcError('negativeArea', 'openings');
    steps.push({ label: 'Net area', expr: `${show(gross, A)} − ${show(ded, A)}`, value: show(net, A) }); return net;
  };
  const line = (label: string, v: Rat, u: string, more: Partial<ResultLine> = {}) => lines.push({ label, qty: ratStr(u in { kg: 1, litre: 1 } || !isUnit(u) ? v : convert(v, u)), unit: u, ...more });
  const volU = A === 'm2' || A === 'cm2' || A === 'mm2' ? 'm3' : 'ft3';
  switch (key) {
    case 'area': { const n = netArea(); line('Net area', n, A); const th = F('thickness'); if (th) { const v = mul(n, th); steps.push({ label: 'Volume', expr: `${show(n, A)} × ${show(th, L)}`, value: show(v, volU) }); line('Volume at this thickness', v, volU); } break; }
    case 'tile': {
      const n = netArea(), req = mul(n, factor()), c = pos(need('cover'), 'cover'); steps.push({ label: 'With waste', expr: `${show(n, A)} × (1 + ${pct()})`, value: show(req, A) });
      const b = ceil(div(req, c)), x = need('extra').n; steps.push({ label: 'Boxes', expr: `${show(req, A)} ÷ ${show(c, A)} = ${decStr(div(req, c))}, ↑${x ? ` + ${x}` : ''}`, value: `${b + x}` });
      line('Tile required', req, A, { purchase: { count: `${b + x}`, unit: 'box' } }); break;
    }
    case 'paint': {
      const n = netArea(); const coat = (label: string, coats: Rat, cover: Rat, pack: Rat, w: Rat) => { const lt = mul(div(mul(n, coats), pos(cover, 'cover')), w), p = ceil(div(lt, pos(pack, 'pack'))); steps.push({ label, expr: `${show(n, A)} × ${coats.n} ÷ ${show(cover, A)}/L × (1 + ${pct()})`, value: `${decStr(lt)} L → ${p} × ${decStr(pack)} L` }); line(label, lt, 'litre', { purchase: { count: `${p}`, unit: `${decStr(pack)} L` } }); };
      coat('Paint', pos(need('coats'), 'coats'), need('cover'), need('pack'), factor());
      const pc = need('pCoats'); if (pc.n > 0n) coat('Primer', pc, need('pCover'), need('pPack'), factor()); break;
    }
    case 'volume': {
      for (const [k, label] of [['excavation', 'Excavation'], ['concrete', 'Ordered concrete'], ['compacted', 'Compacted fill']] as const) {
        const rows = G('pours').filter((x) => x.r.kind === k); if (!rows.length) continue;
        const v = sum(rows.map((r) => { const q = mul(mul(mul(r.v('l'), r.v('w')), r.v('d')), r.v('n')); steps.push({ label, name: r.name, expr: `${show(r.v('l'), L)} × ${show(r.v('w'), L)} × ${show(r.v('d'), L)} × ${r.v('n').n}`, value: show(q, volU) }); return q; }));
        if (k === 'concrete') { const q = mul(v, factor()); steps.push({ label: 'With waste', expr: `${show(v, volU)} × (1 + ${pct()})`, value: show(q, volU) }); line(label, q, volU); } else line(label, v, volU);
      }
      break;
    }
    case 'yield': {
      const n = netArea(); let work: Rat, u: string; const per = inp.fields.per; const src = inp.fields.yieldSource?.trim(); if (!src) throw new CalcError('missing', 'yieldSource', 'Source of the yields');
      if (inp.fields.basis === 'volume') { const v = mul(n, need('thickness')); u = per === 'm' ? 'm3' : 'ft3'; work = convert(v, u); steps.push({ label: 'Volume', expr: `${show(n, A)} × ${show(need('thickness'), L)}`, value: show(v, u) }); } else { u = per === 'm' ? 'm2' : 'ft2'; work = convert(n, u); }
      if (per === '100ft') work = div(work, rat(100));
      for (const m of G('items')) {
        if (!m.r.yield?.trim()) throw new CalcError('missingYield', 'items', m.name);
        const req = mul(mul(work, m.v('yield')), add(ONE, div(m.v('waste'), rat(100)))), pk = pos(m.v('pack'), 'pack'), c = ceil(div(req, pk));
        steps.push({ label: 'Material', name: m.name, expr: `${decStr(work)} ${per === '100ft' ? '× 100 ' : ''}${unit(u).label} × ${decStr(m.v('yield'))} × (1 + ${decStr(m.v('waste'))}%)`, value: `${decStr(req)} ${m.r.unit}` });
        lines.push({ label: 'Material', name: m.name, qty: ratStr(req), unit: m.r.unit || '', purchase: { count: `${c}`, unit: cmp(pk, ONE) === 0 ? m.r.unit || '' : `${decStr(pk)} ${m.r.unit}` } });
      }
      break;
    }
    case 'steel': {
      if (!inp.fields.massSource?.trim()) throw new CalcError('missing', 'massSource', 'Source of the mass values');
      const kg = sum(G('bars').map((b) => { const m = convert(mul(b.v('l'), b.v('n')), 'm'), k = mul(m, pos(b.v('mass'), 'mass')); steps.push({ label: 'Bar', name: b.name, expr: `${show(b.v('l'), 'm')} × ${b.v('n').n} × ${decStr(b.v('mass'))} kg/m`, value: `${decStr(k)} kg` }); return k; }));
      const q = mul(kg, factor()); steps.push({ label: 'With waste', expr: `${decStr(kg)} kg × (1 + ${pct()})`, value: `${decStr(q)} kg` }); line('Steel', q, 'kg'); break;
    }
    case 'timber': {
      let v = ZERO, a = ZERO; for (const p of G('parts')) { const fa = mul(mul(p.v('l'), p.v('w')), p.v('n')), vo = mul(fa, p.v('t')); a = add(a, fa); v = add(v, vo); steps.push({ label: 'Piece', name: p.name, expr: `${show(p.v('l'), L)} × ${show(p.v('w'), L)} × ${show(p.v('t'), L === 'ft' ? 'in' : L)} × ${p.v('n').n}`, value: `${show(fa, A)}, ${show(vo, volU)}` }); }
      line('Solid volume with waste', mul(v, factor()), volU); line('Face area with waste', mul(a, factor()), A); steps.push({ label: 'Waste', expr: `× (1 + ${pct()})`, value: `${show(mul(a, factor()), A)}, ${show(mul(v, factor()), volU)}` }); break;
    }
    case 'fabric': {
      const roll = pos(need('roll'), 'roll'), seam = mul(need('seam'), rat(2)), rep = F('repeat'); let len = ZERO, area = ZERO;
      for (const p of G('pieces')) {
        const fit = (l: Rat, w: Rat) => { const W = add(w, seam); if (cmp(W, roll) > 0) return null; const across = div(roll, W); const k = across.n / across.d; let cl = add(l, seam); if (rep && rep.n > 0n) cl = mul(rat(ceil(div(cl, rep))), rep); return { len: mul(rat(ceil(div(p.v('n'), rat(k)))), cl), k, cl }; };
        const straight = fit(p.v('l'), p.v('w')), turned = p.r.dir === 'free' ? fit(p.v('w'), p.v('l')) : null; const best = straight && turned ? (cmp(turned.len, straight.len) < 0 ? turned : straight) : (straight ?? turned);
        if (!best) throw new CalcError('widerThanRoll', 'pieces', p.name);
        area = add(area, mul(mul(p.v('l'), p.v('w')), p.v('n'))); len = add(len, best.len);
        steps.push({ label: 'Piece', name: p.name, expr: `${p.v('n').n} ÷ ${best.k} ↑ × ${show(best.cl, L)}`, value: show(best.len, L) });
      }
      const q = mul(len, factor()); steps.push({ label: 'With waste', expr: `${show(len, L)} × (1 + ${pct()})`, value: show(q, L) }); line('Roll length', q, L); line('Net piece area only', area, A, { lowerBound: true }); break;
    }
    case 'cabinet': {
      const a = sum(G('parts').map((p) => { const q = mul(mul(mul(p.v('l'), p.v('w')), p.v('faces')), p.v('n')); steps.push({ label: 'Part', name: p.name, expr: `${show(p.v('l'), L)} × ${show(p.v('w'), L)} × ${p.v('faces').n} × ${p.v('n').n}`, value: show(q, A) }); return q; }));
      const q = mul(a, factor()); steps.push({ label: 'With waste', expr: `${show(a, A)} × (1 + ${pct()})`, value: show(q, A) }); line('Finished area', q, A);
      for (const e of G('edges')) { const r = mul(e.v('l'), e.v('n')); steps.push({ label: 'Running length', name: e.name, expr: `${show(e.v('l'), L)} × ${e.v('n').n}`, value: show(r, L) }); lines.push({ label: 'Running length', name: e.name, qty: ratStr(convert(r, L)), unit: L }); }
      for (const f of G('fittings')) lines.push({ label: 'Item', name: f.name, qty: ratStr(f.v('n')), unit: f.r.unit || '' });
    }
  }
  if (lines.some((l) => l.qty.startsWith('-'))) throw new CalcError('negativeArea');
  return { lines, steps };
}
const isUnit = (u: string) => { try { unit(u); return true; } catch { return false; } };
/** Money for a result line. A missing rate stays unknown; it is never treated as free. */
export function lineCost(l: ResultLine, price: number | null | undefined): number | null { if (price == null) return null; const q = l.purchase ? parseDec(l.purchase.count)! : ratFrom(l.qty); const r = mul(q, rat(price)); return Number((r.n * 2n + r.d) / (2n * r.d)); }
export const unitLabel = (u: string) => (isUnit(u) ? unit(u).label : u);
export const purchaseText = (l: ResultLine) => (l.purchase ? `${l.purchase.count} × ${l.purchase.unit}` : '');
