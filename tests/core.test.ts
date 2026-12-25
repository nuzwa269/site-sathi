import { describe, expect, it } from 'vitest';
import { parseQuantity, formatQuantity, convert } from '../src/core/units';
import { ratStr, decStr, parseDec, rat, roundHalfUp, ceil } from '../src/core/rational';
import { parseMoney, moneyText } from '../src/core/money';
import { normalize, textDir } from '../src/core/text';
import { canonical } from '../src/core/hash';
import { newId, isId } from '../src/core/id';

const len = (s: string, d?: string) => parseQuantity(s, 'length', d);
describe('T10 exact lengths', () => {
  it.each(['5 ft 7½ in', '5\' 7 1/2"', '5ft 7.5in', '5 feet 7 1/2 inches', '۵ ft ۷ ۱/۲ in', '5ft 7 1/2', '5 ft - 7 1/2 in', '5 feet and 7 1/2 inches', '1714.5 mm', '171.45cm', '1.7145 m', '1,714.5 mm'])('%s is exactly 1714.5 mm', (s) => {
    const r = len(s); expect(r.ok && ratStr(r.value)).toBe('3429/2');
  });
  it('round-trips to feet and inches without drift', () => {
    const r = len('5 ft 7½ in'); if (!r.ok) throw 0;
    expect(formatQuantity(r.value, 'ftin')).toBe('5 ft 7 1/2 in');
    const back = len(formatQuantity(r.value, 'ftin')); expect(back.ok && ratStr(back.value)).toBe('3429/2');
    expect(decStr(convert(r.value, 'mm'))).toBe('1714.5');
  });
  it('5ft2in is a compound length', () => { const r = len('5ft2in'); expect(r.ok && ratStr(r.value)).toBe('7874/5'); });
  it('supports yards and running feet', () => {
    const a = len('2 yd'); expect(a.ok && ratStr(a.value)).toBe('9144/5');
    const b = len('12 rft'); expect(b.ok && b.unit).toBe('rft');
  });
});
describe('T11 no silent conversion', () => {
  it('area typed as a length is refused', () => { expect(len('17 m²')).toMatchObject({ ok: false, error: 'wrongDimension' }); expect(parseQuantity('5 m', 'area')).toMatchObject({ ok: false, error: 'wrongDimension' }); });
  it('marla needs a named local scale', () => {
    expect(parseQuantity('5 marla', 'area')).toMatchObject({ ok: false, error: 'needLocalScale' });
    const r = parseQuantity('5 marla', 'area', undefined, { name: 'Lahore 225', marlaSqFt: '225', kanalMarla: '20' });
    expect(r.ok && decStr(convert(r.value, 'ft2'))).toBe('1125'); expect(r.ok && r.scale?.name).toBe('Lahore 225');
    expect(len('5 marla')).toMatchObject({ ok: false, error: 'wrongDimension' });
  });
  it.each([['1,5 m', 'ambiguousNumber'], ['1,714 mm', 'ambiguousNumber'], ['', 'empty'], ['-4 m', 'negative'], ['5 cubits', 'unknownUnit'], ['12', 'missingUnit'], ['5 ft 14 in', 'badCompound'], ['5.5 ft 3 in', 'badCompound'], ['7 9/4 in', 'badFraction'], ['abc', 'ambiguousNumber'], ['5 m 3 ft', 'badCompound']])('%s → %s', (s, e) => expect(len(s)).toMatchObject({ ok: false, error: e }));
  it('zero is a value, blank is missing', () => { expect(len('0 mm').ok).toBe(true); expect(len(' ')).toMatchObject({ error: 'empty' }); });
});
describe('numbers and money', () => {
  it('half-up rounding', () => { expect(roundHalfUp(rat(5, 2))).toBe(3n); expect(roundHalfUp(rat(-5, 2))).toBe(-3n); expect(roundHalfUp(parseDec('1.005')!)).toBe(1n); expect(ceil(rat(187, 15))).toBe(13n); expect(ceil(rat(12))).toBe(12n); });
  it('money parsing is exact', () => { expect(parseMoney('1,000,000', 'PKR')).toBe(100000000); expect(parseMoney('0.1', 'PKR')).toBe(10); expect(parseMoney('1.234', 'PKR')).toBeNull(); expect(parseMoney('۵۰۰', 'PKR')).toBe(50000); expect(parseMoney('12,5', 'PKR')).toBeNull(); expect(moneyText(11550, 'PKR')).toBe('115.50'); expect(moneyText(-5, 'PKR')).toBe('-0.05'); expect(moneyText(1234567, 'JPY')).toBe('1,234,567'); });
});
describe('text', () => {
  it('normalises Urdu and Arabic variants for search only', () => { expect(normalize('كيك')).toBe(normalize('کیک')); expect(normalize('  Hinge   É ')).toBe('hinge e'); expect(normalize('گھر')).toBe(normalize('گهر')); });
  it('direction', () => { expect(textDir('۵ کمرہ')).toBe('rtl'); expect(textDir('W-14 دروازہ')).toBe('ltr'); expect(textDir('123')).toBe('auto'); });
  it('canonical and ids', () => { expect(canonical({ b: 1, a: [undefined, { z: 1, y: undefined }] })).toBe('{"a":[null,{"z":1}],"b":1}'); expect(isId(newId('clip'))).toBe(true); });
});
