import { describe, expect, it } from 'vitest';
import { keys } from '../scripts/i18n-keys.mjs';
import { ur } from '../src/i18n/ur';
import { UNITS } from '../src/core/units';
const SAME = new Set([...UNITS.filter((u) => u.key !== 'rft' && u.key !== 'l').map((u) => u.label), 'Site Sathi', 'Escape', 'Tab', 'M12 5v14M5 12h14', '5 ft 7 1/2 in']);
describe('T05 complete Urdu interface', () => {
  const all = keys(new URL('../src', import.meta.url).pathname);
  it('every fixed text has a translation', () => { expect([...all.keys()].filter((k) => !SAME.has(k) && !(k in ur))).toEqual([]); expect(all.size).toBeGreaterThan(1200); });
  it('placeholders survive translation', () => { const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(); for (const [k, v] of Object.entries(ur)) expect([k, ph(v)]).toEqual([k, ph(k)]); });
  it('translations are in Urdu script', () => { const latinOnly = Object.entries(ur).filter(([k, v]) => !/[\u0600-\u06ff]/.test(v) && !/^(MDF|HDF|BOQ)$/.test(k)); expect(latinOnly).toEqual([]); });
});
