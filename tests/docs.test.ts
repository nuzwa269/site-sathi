import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderPdf, unsupported, type Fonts } from '../src/docs/pdf';
import { toCsv, toXlsx } from '../src/docs/sheets';
import type { Doc } from '../src/docs/model';
import { inspect } from '../src/media/scan';
import { fx } from './fx';
const f = (n: string) => new Uint8Array(readFileSync(new URL(`../public/fonts/${n}.ttf`, import.meta.url)));
export const fonts: Fonts = { sans: f('NotoSans_400Regular'), sansBold: f('NotoSans_700Bold'), urdu: f('NotoNastaliqUrdu_400Regular'), urduBold: f('NotoNastaliqUrdu_700Bold') };
const doc = (lang: 'en' | 'ur'): Doc => ({ title: lang === 'en' ? 'Quotation Q-001' : 'کوٹیشن Q-001', lang, subtitle: 'House 07 — باورچی خانہ', head: ['Operator Interiors', 'Phone +92 300 1234567'], logo: { bytes: fx('plain.jpg'), mime: 'image/jpeg', width: 120, height: 80 }, foot: 'Q-001 r1', page: (n, o) => `${n} / ${o}`,
  blocks: [{ t: 'banner', text: 'Superseded (see revision C) — پرانا نقشہ' }, { t: 'kv', rows: [['Client', 'محمد علی (Block 5)'], ['Address', 'مکان نمبر 12، گلی W-14، لاہور']] }, { t: 'table', name: 'Lines', cols: [{ label: 'Item', w: 50 }, { label: 'Qty', w: 15, align: 'end', num: true }, { label: 'Amount', w: 25, align: 'end', num: true }], rows: [['Wardrobe 2396 mm × 5′ 7½″ with soft-close hinges and oak veneer in two coats', '2', '1,200.50'], ['دروازہ 7 فٹ، سفید پالش (matt)', '1', '900'], ['=HYPERLINK("x")', '1', '1']], foot: [['Subtotal', '2,101.50'], ['Total', 'PKR 2,101.50']] }, { t: 'img', bytes: fx('plain.jpg'), mime: 'image/jpeg', width: 120, height: 80, caption: 'Photo' }, { t: 'sign', labels: ['Client', 'Contractor'] }] });
describe('documents', () => {
  it('PDF embeds its fonts, passes our own media check and warns about missing scripts', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ss-'));
    for (const l of ['en', 'ur'] as const) { const b = await renderPdf(doc(l), fonts); expect(inspect(b)).toMatchObject({ ok: true, kind: 'pdf' }); writeFileSync(join(dir, `${l}.pdf`), b); const t = execFileSync('pdffonts', [join(dir, `${l}.pdf`)]).toString().split('\n').slice(2).filter(Boolean); expect(t.length).toBeGreaterThan(1); expect(t.every((x) => /Identity-H\s+yes/.test(x))).toBe(true); }
    if (process.env.KEEP) writeFileSync(process.env.KEEP, dir);
    expect(unsupported(doc('en'), fonts)).toEqual([]); expect(unsupported({ ...doc('en'), title: '柜门' }, fonts)).toEqual(['柜', '门']);
  });
  it('spreadsheet output neutralises formulas and is a valid workbook', async () => {
    const c = await toCsv(doc('en')).text(); expect(c).toContain(`"'=HYPERLINK(""x"")"`); expect(c).toContain('"1,200.50"');
    const x = await toXlsx(doc('ur')); const dir = mkdtempSync(join(tmpdir(), 'ss-')), p = join(dir, 'a.xlsx'); writeFileSync(p, new Uint8Array(await x.arrayBuffer())); expect(inspect(new Uint8Array(await x.arrayBuffer()))).toMatchObject({ ok: true, kind: 'xlsx' });
    const out = execFileSync('python3', ['-I', '-c', 'import openpyxl,sys\nw=openpyxl.load_workbook(sys.argv[1]);s=w.worksheets[1]\nprint(s["C2"].value,s["B2"].value,s["A4"].data_type)', p]).toString().trim(); expect(out).toBe('1200.5 2 s');
  });
});
