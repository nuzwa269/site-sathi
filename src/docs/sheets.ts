import type { Doc } from './model';
import { ZipWriter } from '../backup/zip';
const plain = (s: string) => /^-?\d+(?:\.\d+)?$/.test(s) && !/^-?0\d/.test(s) && s.length < 16;
/** Text that a spreadsheet would run as a formula is kept as text. */
const safe = (s: string) => (/^[=@\t\r]|^[+-](?![\d\s.])/.test(s) ? `'${s}` : s);
const tables = (d: Doc) => d.blocks.filter((b) => b.t === 'table');
export function toCsv(d: Doc): Blob {
  const q = (s: string) => { const v = safe(s); return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
  const out: string[] = [q(d.title), ...(d.subtitle ? [q(d.subtitle)] : [])];
  for (const b of d.blocks) if (b.t === 'kv') out.push(...b.rows.map((r) => r.map(q).join(',')));
  for (const t of tables(d)) { out.push('', q(t.name), t.cols.map((c) => q(c.label)).join(','), ...t.rows.map((r) => r.map(q).join(',')), ...(t.foot ?? []).map((r) => r.map(q).join(','))); }
  return new Blob(['\uFEFF', out.join('\r\n')], { type: 'text/csv;charset=utf-8' });
}
 
const x = (s: string) => s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = (i: number): string => (i >= 26 ? colName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
export async function toXlsx(d: Doc): Promise<Blob> {
  const z = new ZipWriter(false), enc = (s: string) => new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${s}`); const names = new Set<string>();
  const sheets = tables(d).map((t, i) => { let n = t.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 28) || `Sheet${i + 1}`; while (names.has(n.toLowerCase())) n = `${n.slice(0, 25)} ${i + 1}`; names.add(n.toLowerCase()); return { n, t }; });
  const kv = d.blocks.flatMap((b) => (b.t === 'kv' ? b.rows : [])), info = [[d.title], ...(d.subtitle ? [[d.subtitle]] : []), ...kv];
  const all: { n: string; rows: string[][]; head: number; num: boolean[] }[] = [{ n: 'Info', rows: info, head: 0, num: [] }, ...sheets.map(({ n, t }) => ({ n: n === 'Info' ? 'Info 2' : n, rows: [t.cols.map((c) => c.label), ...t.rows, ...(t.foot ?? []).map(([k, v]) => [...Array<string>(Math.max(0, t.cols.length - 2)).fill(''), k, v])], head: 1, num: t.cols.map((c) => !!c.num) }))];
  await z.add('[Content_Types].xml', enc(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${all.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`), true);
  await z.add('_rels/.rels', enc('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'), true);
  await z.add('xl/workbook.xml', enc(`<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${all.map((s, i) => `<sheet name="${x(s.n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`), true);
  await z.add('xl/_rels/workbook.xml.rels', enc(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${all.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${all.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`), true);
  await z.add('xl/styles.xml', enc('<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf fontId="0"/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>'), true);
  for (const [i, s] of all.entries()) {
    const cell = (v: string, r: number, c: number) => { const ref = `${colName(c)}${r + 1}`, st = r < s.head ? ' s="1"' : '', n = v.replace(/,/g, ''); return !v ? '' : s.num[c] && r >= s.head && plain(n) ? `<c r="${ref}"${st}><v>${n}</v></c>` : `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`; };
    await z.add(`xl/worksheets/sheet${i + 1}.xml`, enc(`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"${d.lang === 'ur' ? ' rightToLeft="1"' : ''}/></sheetViews><cols>${Array.from({ length: Math.max(1, ...s.rows.map((r) => r.length)) }, (_, c) => `<col min="${c + 1}" max="${c + 1}" width="22" customWidth="1"/>`).join('')}</cols><sheetData>${s.rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => cell(v, ri, ci)).join('')}</row>`).join('')}</sheetData></worksheet>`), true);
  }
  return z.finish('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}
