import { type Rat, rat, mul, div, parseDec, add, ratStr, ratFrom, toDec, decStr, roundHalfUp, cmp, sub } from './rational';

export type Dim = 'length' | 'area' | 'volume';
export interface Unit { key: string; dim: Dim; label: string; /** exact factor to mm, mm² or mm³ */ f: Rat; aliases: string[] }
const IN = rat(254, 10), FT = rat(3048, 10), YD = rat(9144, 10), CM = rat(10), M = rat(1000);
const p2 = (a: Rat) => mul(a, a), p3 = (a: Rat) => mul(mul(a, a), a);
export const UNITS: Unit[] = [
  { key: 'mm', dim: 'length', label: 'mm', f: rat(1), aliases: ['mm', 'millimeter', 'millimeters', 'millimetre', 'millimetres'] },
  { key: 'cm', dim: 'length', label: 'cm', f: CM, aliases: ['cm', 'centimeter', 'centimeters', 'centimetre', 'centimetres'] },
  { key: 'm', dim: 'length', label: 'm', f: M, aliases: ['m', 'meter', 'meters', 'metre', 'metres'] },
  { key: 'in', dim: 'length', label: 'in', f: IN, aliases: ['in', 'inch', 'inches', '"', '″', '”', "''"] },
  { key: 'ft', dim: 'length', label: 'ft', f: FT, aliases: ['ft', 'foot', 'feet', "'", '′', '’'] },
  { key: 'yd', dim: 'length', label: 'yd', f: YD, aliases: ['yd', 'yard', 'yards'] },
  { key: 'rft', dim: 'length', label: 'running ft', f: FT, aliases: ['rft', 'running ft', 'running feet', 'running foot'] },
  { key: 'mm2', dim: 'area', label: 'mm²', f: rat(1), aliases: ['mm2', 'mm²', 'sq mm', 'sqmm'] },
  { key: 'cm2', dim: 'area', label: 'cm²', f: p2(CM), aliases: ['cm2', 'cm²', 'sq cm', 'sqcm'] },
  { key: 'm2', dim: 'area', label: 'm²', f: p2(M), aliases: ['m2', 'm²', 'sq m', 'sqm', 'square meter', 'square meters', 'square metre', 'square metres'] },
  { key: 'in2', dim: 'area', label: 'in²', f: p2(IN), aliases: ['in2', 'in²', 'sq in', 'sqin', 'square inch', 'square inches'] },
  { key: 'ft2', dim: 'area', label: 'ft²', f: p2(FT), aliases: ['ft2', 'ft²', 'sq ft', 'sqft', 'sft', 'square foot', 'square feet'] },
  { key: 'yd2', dim: 'area', label: 'yd²', f: p2(YD), aliases: ['yd2', 'yd²', 'sq yd', 'sqyd', 'square yard', 'square yards'] },
  { key: 'mm3', dim: 'volume', label: 'mm³', f: rat(1), aliases: ['mm3', 'mm³'] },
  { key: 'm3', dim: 'volume', label: 'm³', f: p3(M), aliases: ['m3', 'm³', 'cu m', 'cum', 'cubic meter', 'cubic meters', 'cubic metre', 'cubic metres'] },
  { key: 'ft3', dim: 'volume', label: 'ft³', f: p3(FT), aliases: ['ft3', 'ft³', 'cu ft', 'cuft', 'cft', 'cubic foot', 'cubic feet'] },
  { key: 'in3', dim: 'volume', label: 'in³', f: p3(IN), aliases: ['in3', 'in³', 'cu in'] },
  { key: 'l', dim: 'volume', label: 'litre', f: rat(1000000), aliases: ['l', 'litre', 'litres', 'liter', 'liters'] },
];
export const unit = (key: string): Unit => { const u = UNITS.find((x) => x.key === key); if (!u) throw new Error(`Unknown unit ${key}`); return u; };
export const BASE: Record<Dim, string> = { length: 'mm', area: 'mm2', volume: 'mm3' };

/** Marla and kanal differ by region. They work only with a named local definition, snapshotted per record. */
export interface LocalScale { name: string; marlaSqFt: string; kanalMarla: string }

export type ParseError = 'empty' | 'ambiguousNumber' | 'unknownUnit' | 'wrongDimension' | 'needLocalScale' | 'missingUnit' | 'negative' | 'badFraction' | 'badCompound';
export type Parsed = { ok: true; value: Rat; unit: string; scale?: LocalScale } | { ok: false; error: ParseError; detail?: string };

const FRACS: Record<string, [number, number]> = { '½': [1, 2], '¼': [1, 4], '¾': [3, 4], '⅓': [1, 3], '⅔': [2, 3], '⅛': [1, 8], '⅜': [3, 8], '⅝': [5, 8], '⅞': [7, 8], '⅕': [1, 5], '⅖': [2, 5], '⅗': [3, 5], '⅘': [4, 5], '⅙': [1, 6], '⅚': [5, 6] };
export const latinDigits = (s: string) => s.replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0)).replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660)).replace(/٫/g, '.');

/** Parse one number: 5, 5.25, 7½, 7 1/2, 1/2, 1,714.5 (grouping only when unmistakable). */
export function parseNumber(raw: string): { ok: true; value: Rat } | { ok: false; error: ParseError } {
  let s = latinDigits(raw).trim();
  if (!s) return { ok: false, error: 'empty' };
  if (/^[-−]/.test(s)) return { ok: false, error: 'negative' };
  if (s.includes(',') || s.includes('٬')) {
    if (!/^\d{1,3}(,\d{3})+\.\d+$/.test(s) && !/^\d{1,3}(,\d{3}){2,}$/.test(s)) return { ok: false, error: 'ambiguousNumber' };
    s = s.replace(/,/g, '');
  }
  s = s.replace(/[½¼¾⅓⅔⅛⅜⅝⅞⅕⅖⅗⅘⅙⅚]/g, (c) => ` ${FRACS[c]![0]}/${FRACS[c]![1]}`).replace(/⁄/g, '/').trim();
  const m = /^(?:(\d+)(?:\s+|\s*[-+]\s*))?(\d+)\s*\/\s*(\d+)$/.exec(s);
  if (m) {
    const d = BigInt(m[3]!), n = BigInt(m[2]!);
    if (d === 0n || (m[1] && n >= d)) return { ok: false, error: 'badFraction' };
    return { ok: true, value: add(rat(BigInt(m[1] ?? 0)), rat(n, d)) };
  }
  const v = parseDec(s);
  return v ? { ok: true, value: v } : { ok: false, error: 'ambiguousNumber' };
}

const ALIASES = UNITS.flatMap((u) => u.aliases.map((a) => [a, u.key] as const)).concat([['marla', 'marla'], ['marlas', 'marla'], ['kanal', 'kanal'], ['kanals', 'kanal']]).sort((a, b) => b[0].length - a[0].length);
type Tok = { num: string; unit: string | null; word: string };
function tokens(input: string): Tok[] | null {
  const out: Tok[] = [];
  let r = input.trim().toLowerCase().replace(/\s+/g, ' ');
  while (r) {
    const m = /^[\d.,٬\s/½¼¾⅓⅔⅛⅜⅝⅞⅕⅖⅗⅘⅙⅚⁄−-]+/.exec(r);
    if (!m || !/[\d½¼¾⅓⅔⅛⅜⅝⅞⅕⅖⅗⅘⅙⅚]/.test(m[0])) return null;
    r = r.slice(m[0].length);
    const num = out.length ? m[0].replace(/^[\s-]+/, '') : m[0];
    const hit = ALIASES.find(([a]) => {
      if (!r.startsWith(a)) return false;
      const rest = r.slice(a.length);
      if (/[a-z]$/.test(a) && /^[a-z²³]/.test(rest)) return false;
      return !(/[23]$/.test(a) && /^[a-z0-9'"′″]/.test(rest));
    });
    if (hit) { out.push({ num, unit: hit[1], word: hit[0] }); r = r.slice(hit[0].length).replace(/^[\s,.]*(?:and\s+)?/, ''); }
    else { const w = /^\S*/.exec(r)![0]; out.push({ num, unit: null, word: w }); r = r.slice(w.length).trim(); }
  }
  return out;
}

/**
 * Parse what the operator typed. The caller says which kind of quantity it expects and the default unit used
 * when none is typed. Nothing is ever converted between length, area and volume.
 */
export function parseQuantity(raw: string, dim: Dim, defaultUnit?: string, scale?: LocalScale): Parsed {
  const s = latinDigits(raw).trim();
  if (!s) return { ok: false, error: 'empty' };
  if (/^[-−]/.test(s)) return { ok: false, error: 'negative' };
  const ts = tokens(s);
  if (!ts || !ts.length) return { ok: false, error: 'ambiguousNumber' };
  const bad = ts.find((t) => !t.unit && t.word);
  if (bad) return { ok: false, error: 'unknownUnit', detail: bad.word };
  if (ts.length === 1) {
    const t = ts[0]!;
    const num = parseNumber(t.num.trim());
    if (!num.ok) return num;
    const key = t.unit ?? defaultUnit;
    if (!key) return { ok: false, error: 'missingUnit' };
    if (key === 'marla' || key === 'kanal') {
      if (dim !== 'area') return { ok: false, error: 'wrongDimension', detail: key };
      if (!scale) return { ok: false, error: 'needLocalScale', detail: key };
      const marla = mul(parseDec(scale.marlaSqFt)!, unit('ft2').f);
      const f = key === 'marla' ? marla : mul(marla, parseDec(scale.kanalMarla)!);
      return { ok: true, value: mul(num.value, f), unit: key, scale: { ...scale } };
    }
    const u = unit(key);
    if (u.dim !== dim) return { ok: false, error: 'wrongDimension', detail: u.label };
    return { ok: true, value: mul(num.value, u.f), unit: key };
  }
  // Compound feet and inches only.
  if (dim !== 'length') return { ok: false, error: ts.some((t) => t.unit && t.unit in { ft: 1, in: 1 }) ? 'wrongDimension' : 'badCompound', detail: ts.map((t) => t.word).join(' ') };
  if (ts.length !== 2 || ts[0]!.unit !== 'ft' || (ts[1]!.unit && ts[1]!.unit !== 'in')) return { ok: false, error: 'badCompound' };
  const a = parseNumber(ts[0]!.num.trim()), b = parseNumber(ts[1]!.num.trim());
  if (!a.ok) return a;
  if (!b.ok) return b;
  if (a.value.d !== 1n || cmp(b.value, rat(12)) >= 0) return { ok: false, error: 'badCompound' };
  return { ok: true, value: add(mul(a.value, FT), mul(b.value, IN)), unit: 'ftin' };
}

export const convert = (base: Rat, to: string) => div(base, unit(to).f);
/** Feet and inches to the nearest 1/16 in, flagged when that is not exact. */
export function formatFtIn(mm: Rat, den = 16): { text: string; exact: boolean } {
  const total = div(mm, IN);
  const sixteenths = roundHalfUp(mul(total, rat(den)));
  const exact = cmp(rat(sixteenths, den), total) === 0;
  const ft = sixteenths / BigInt(12 * den);
  const rem = sub(rat(sixteenths, den), rat(ft * 12n));
  const w = rem.n / rem.d, f = sub(rem, rat(w));
  const inch = f.n === 0n ? `${w}` : w === 0n ? `${f.n}/${f.d}` : `${w} ${f.n}/${f.d}`;
  return { text: ft ? `${ft} ft ${inch} in` : `${inch} in`, exact };
}
export function formatQuantity(base: Rat | string, to: string, places = 3): string {
  const v = typeof base === 'string' ? ratFrom(base) : base;
  if (to === 'ftin') { const r = formatFtIn(v); return (r.exact ? '' : '≈ ') + r.text; }
  if (to === 'marla' || to === 'kanal') return `${toDec(div(v, unit('ft2').f), places).text} ft²`;
  const d = toDec(convert(v, to), places);
  return `${d.exact ? '' : '≈ '}${d.text} ${unit(to).label}`;
}
export { ratStr, ratFrom, decStr };
