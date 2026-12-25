/** Exact rational arithmetic on BigInt. No binary floating point is used for quantities or money. */
export interface Rat { n: bigint; d: bigint }
const abs = (a: bigint) => (a < 0n ? -a : a);
const gcd = (a: bigint, b: bigint): bigint => { a = abs(a); b = abs(b); while (b) [a, b] = [b, a % b]; return a || 1n; };
export function rat(n: bigint | number, d: bigint | number = 1n): Rat {
  let N = BigInt(n), D = BigInt(d);
  if (D === 0n) throw new RangeError('Division by zero');
  if (D < 0n) { N = -N; D = -D; }
  const g = gcd(N, D);
  return { n: N / g, d: D / g };
}
export const ZERO = rat(0), ONE = rat(1);
export const add = (a: Rat, b: Rat) => rat(a.n * b.d + b.n * a.d, a.d * b.d);
export const sub = (a: Rat, b: Rat) => rat(a.n * b.d - b.n * a.d, a.d * b.d);
export const mul = (a: Rat, b: Rat) => rat(a.n * b.n, a.d * b.d);
export const div = (a: Rat, b: Rat) => rat(a.n * b.d, a.d * b.n);
export const cmp = (a: Rat, b: Rat) => { const x = a.n * b.d - b.n * a.d; return x < 0n ? -1 : x > 0n ? 1 : 0; };
export const sum = (xs: Rat[]) => xs.reduce(add, ZERO);
export const ceil = (a: Rat): bigint => { const q = a.n / a.d; return a.n > 0n && a.n % a.d !== 0n ? q + 1n : q; };
/** Round half away from zero ("half up" on magnitude). */
export const roundHalfUp = (a: Rat): bigint => { const m = abs(a.n) * 2n + a.d; const q = m / (2n * a.d); return a.n < 0n ? -q : q; };
/** Parse a plain decimal such as "18.70". Exact. Returns null when it is not a plain decimal. */
export function parseDec(s: string): Rat | null {
  const m = /^([+-]?)(\d+)(?:\.(\d+))?$|^([+-]?)\.(\d+)$/.exec(s.trim());
  if (!m) return null;
  const neg = (m[1] ?? m[4]) === '-';
  const int = m[2] ?? '0', fr = m[3] ?? m[5] ?? '';
  const v = rat(BigInt(int + fr), 10n ** BigInt(fr.length));
  return neg ? rat(-v.n, v.d) : v;
}
export const ratStr = (a: Rat) => (a.d === 1n ? `${a.n}` : `${a.n}/${a.d}`);
export function ratFrom(s: string): Rat {
  const m = /^(-?\d+)(?:\/(\d+))?$/.exec(s);
  if (!m) throw new Error(`Invalid rational ${s}`);
  return rat(BigInt(m[1]!), m[2] ? BigInt(m[2]) : 1n);
}
/** Decimal text with up to `places` digits. `exact` is false when digits were dropped. */
export function toDec(a: Rat, places = 6): { text: string; exact: boolean } {
  const p = 10n ** BigInt(places);
  const r = roundHalfUp(mul(a, rat(p)));
  const exact = cmp(rat(r, p), a) === 0;
  const s = abs(r).toString().padStart(places + 1, '0');
  const i = s.slice(0, s.length - places), f = places ? s.slice(s.length - places).replace(/0+$/, '') : '';
  return { text: `${r < 0n ? '-' : ''}${i}${f ? `.${f}` : ''}`, exact };
}
export const decStr = (a: Rat, places = 4) => toDec(a, places).text;
export const toNum = (a: Rat) => Number(a.n) / Number(a.d);
