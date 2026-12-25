import { type Rat, rat, mul, roundHalfUp, parseDec } from './rational';
import { latinDigits } from './units';
/** Money is an integer count of minor units. */
export const CURRENCIES = ['PKR', 'USD', 'EUR', 'GBP', 'AED', 'SAR', 'QAR', 'KWD', 'OMR', 'BHD', 'INR', 'CAD', 'AUD', 'CNY', 'TRY', 'JPY'] as const;
const DIGITS: Record<string, number> = { JPY: 0, KWD: 3, OMR: 3, BHD: 3 };
export const minorDigits = (cur: string) => DIGITS[cur] ?? 2;
export const minorFactor = (cur: string) => rat(10n ** BigInt(minorDigits(cur)));
export function parseMoney(raw: string, cur: string): number | null {
  let s = latinDigits(raw).trim();
  if (/^\d{1,3}(,\d{2,3})*,\d{3}(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  const v = parseDec(s);
  if (!v || v.n < 0n) return null;
  const m = mul(v, minorFactor(cur));
  if (m.d !== 1n || m.n > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(m.n);
}
/** Convert an exact major-unit amount to minor units with explicit half-up rounding. */
export const toMinor = (major: Rat, cur: string) => Number(roundHalfUp(mul(major, minorFactor(cur))));
export const roundMinor = (r: Rat) => Number(roundHalfUp(r));
export function moneyText(minor: number, cur: string): string {
  const d = minorDigits(cur), neg = minor < 0;
  const s = Math.abs(minor).toString().padStart(d + 1, '0');
  const i = s.slice(0, s.length - d).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}${i}${d ? `.${s.slice(s.length - d)}` : ''}`;
}
export const fmtMoney = (minor: number | null | undefined, cur: string) => (minor == null ? '—' : `${cur} ${moneyText(minor, cur)}`);
export const moneyInput = (minor: number | null | undefined, cur: string) => (minor == null ? '' : moneyText(minor, cur).replace(/,/g, ''));
