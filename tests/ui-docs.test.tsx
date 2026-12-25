// @vitest-environment jsdom
import './domsetup';
import { act, cleanup, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { open, type Ui } from './ui';
import { PRIVATE, rich } from './rich';
import { file, fx } from './fx';
import { inspect } from '../src/media/scan';
afterEach(cleanup);
const set = async (ui: Ui, p: object) => { await act(async () => { const x = ui.repo.tx(); x.settings(p); await x.commit(); }); await ui.settle(); };
const start = async () => { const ui = await open('sqlite'); let r!: Awaited<ReturnType<typeof rich>>; await act(async () => { r = await rich(ui.repo); }); await ui.settle(); return { ui, r }; };
const pdfText = async (b: Blob) => { const d = mkdtempSync(join(tmpdir(), 'ss-')), f = join(d, 'a.pdf'); writeFileSync(f, new Uint8Array(await b.arrayBuffer())); return execFileSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' }); };
const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer());
/** Every readable string in an exported file: raw bytes, and the unpacked parts of workbooks. */
const dump = async (b: Blob, name: string) => { const u = await bytes(b); let s = Buffer.from(u).toString('latin1') + Buffer.from(u).toString('utf8'); if (/\.xlsx$/.test(name)) for (const v of Object.values(unzipSync(u))) s += strFromU8(v); if (/\.pdf$/.test(name)) s += await pdfText(b); return s; };
describe('T32 client view', () => {
  it('shows and exports only permitted fields, with cleaned pictures', async () => {
    const { ui, r } = await start(); await set(ui, { business: { name: 'QX-STUDIO', phone: '', address: '', email: '' } }); await ui.go(`project/${r.p.id}/present`); await ui.click('Preview and share', 0); await ui.settle(); const paper = document.querySelector('.paper')!.textContent!; for (const s of ['QX-DESIGN', 'QX-DESC', 'QX-OAK', '99,000']) expect(paper).toContain(s);
    const secret = [...PRIVATE, 'QX-HIDDEN', 'QX-SUPPLIER', '76,543.21', '7654321', 'QX-HOUSE', 'QX-ADDRESS', 'QX1', 'QX-CAT', r.des.id, r.sup.id]; for (const s of secret) expect(paper, s).not.toContain(s);
    await ui.click('PDF'); await ui.click('XLSX'); await ui.click('CSV'); expect(ui.saved).toHaveLength(3); for (const f of ui.saved) { const t = await dump(f.blob, f.name); for (const s of [...secret, 'GPS', 'SynthCam']) expect(t.includes(s), `${s} in ${f.name}`).toBe(false); expect(f.name).not.toMatch(/HOUSE|SUPPLIER|HIDDEN/); }
    const p = ui.saved[0]!; expect(inspect(await bytes(p.blob)).ok).toBe(true); expect(await pdfText(p.blob)).toContain('QX-DESIGN');
    await ui.click('Close'); await ui.click('Edit', 1); await ui.check('Show the price for the client'); await ui.check('Show finish and shade'); await ui.click('Save'); await ui.click('Preview and share', 0); await ui.settle(); const again = document.querySelector('.paper')!.textContent!; expect(again).not.toContain('99,000'); expect(again).not.toContain('QX-OAK');
  });
  it('the client copy of a quotation holds no cost, markup or margin', async () => {
    const { ui, r } = await start(); await ui.go(`quote/${r.q.id}`); await ui.click('Preview client copy'); await ui.settle(); const s = document.querySelector('.paper')!.textContent!; expect(s).toContain('QX-WORK'); expect(s).not.toMatch(/Markup|markup|Margin|1,000,000\.00/); await ui.click('PDF'); await ui.click('XLSX'); for (const f of ui.saved) expect(await dump(f.blob, f.name)).not.toMatch(/Markup|Margin|1,000,000\.00/);
  });
});
describe('T37 document language', () => {
  it('stays English under the Urdu interface until Urdu is chosen for one document; issued files stay as they were', async () => {
    const { ui, r } = await start(); await ui.go(`project/${r.p.id}/estimates`); await ui.go(`boq/${r.boq.id}`); await ui.click('Open'); await ui.click('Keep a copy in the project'); const kept = ui.repo.list('issuedDoc')[0]!; const before = Buffer.from((await ui.repo.asset(kept.d.asset))!.bytes).toString('base64'); await ui.click('Close');
    await set(ui, { lang: 'ur' }); await ui.go(`quote/${r.q.id}`); const b = [...document.querySelectorAll('button')].find((x) => x.textContent === 'کلائنٹ کی کاپی دیکھیں') ?? [...document.querySelectorAll('button')].find((x) => /کلائنٹ/.test(x.textContent!) && /دیکھ/.test(x.textContent!)); expect(b).toBeTruthy(); await act(async () => { fireEvent.click(b!); }); await ui.settle(); const paper = () => document.querySelector<HTMLElement>('.paper')!; expect(paper().dir).toBe('ltr'); expect(paper().textContent).toMatch(/Quotation/); expect(paper().textContent).not.toMatch(/کوٹیشن/);
    const sel = [...ui.top().querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === 'ur'))!; await act(async () => { fireEvent.change(sel, { target: { value: 'ur' } }); }); await ui.settle(); await ui.settle(); expect(paper().dir).toBe('rtl'); expect(paper().textContent).toMatch(/کوٹیشن/); expect(paper().textContent).toContain('QX-WORK'); await ui.click('PDF'); expect(inspect(await bytes(ui.saved.at(-1)!.blob)).ok).toBe(true);
    await ui.go('home'); await ui.go(`project/${r.p.id}/reports`); const open2 = [...document.querySelectorAll<HTMLButtonElement>('main button')].filter((x) => !x.disabled && x.closest('[role=tabpanel]')); await act(async () => { fireEvent.click(open2[0]!); }); await ui.settle(); await ui.settle(); expect(paper().dir).toBe('ltr');
    expect(Buffer.from((await ui.repo.asset(kept.d.asset))!.bytes).toString('base64')).toBe(before); expect(ui.repo.settings.lang).toBe('ur');
  });
});
describe('T33 mixed languages', () => {
  const TEXT = 'Soft-close قبضہ لگائیں، مفصلات 40 cm، 铰链 ×2 — "ok"\nW-14: ‏۵ عدد';
  it('text survives saving, search and backup unchanged, in its own direction, and warns before a PDF that cannot draw it', async () => {
    const { ui, r } = await start(); let id = ''; await act(async () => { const { addTextClip } = await import('../src/domain/ops'); const x = ui.repo.tx(); id = addTextClip(x, TEXT, { target: { projectId: r.p.id } }).id; x.update('project', r.p.id, { title: '厨房 مطبخ باورچی خانہ Kitchen' }); await x.commit(); });
    await ui.go('library'); const s = document.querySelector<HTMLInputElement>('input[type=search]')!; for (const q of ['قبضه', '铰链', 'soft-CLOSE', 'مفصلات']) { await act(async () => { fireEvent.change(s, { target: { value: q } }); }); await ui.see('1 items'); } s.focus(); expect(document.activeElement).toBe(s);
    await ui.go(`clip/${id}`); const el = document.querySelector('.card.pre.u')!; expect(el.textContent).toBe(TEXT); expect(el.getAttribute('dir')).toBe('auto'); expect(document.querySelector('h2 bdi')).toBeTruthy();
    await ui.go('data'); await ui.click('Save backup file'); const f = ui.saved.at(-1)!; const b = await bytes(f.blob); ui.close(); const o = await open('idb'); await o.go('data'); await o.click('Choose a .ssdb or .ssp file'); await o.files('backup', [file(b, f.name)]); await o.see('Replace everything'); await o.click('Replace everything'); await o.click('Replace'); await o.see('Restored and checked.'); expect(o.repo.get('clip', id)!.d.text).toBe(TEXT); await o.go(`project/${r.p.id}/reports`); const go = [...document.querySelectorAll<HTMLButtonElement>('[role=tabpanel] button')].filter((x) => !x.disabled); await act(async () => { fireEvent.click(go[0]!); }); await o.settle(); await o.settle(); await o.see('The PDF font cannot draw these characters:'); await o.see('厨');
  });
});
describe('T36 refused sharing and saving', () => {
  it('a refused save is not a backup, and sharing falls back to a download', async () => {
    let ok = false; const names: string[] = []; const ui = await open('sqlite', { saver: async (_b, n) => { names.push(n); return ok; } }); let r!: Awaited<ReturnType<typeof rich>>; await act(async () => { r = await rich(ui.repo); }); await ui.go('data'); await ui.click('Save backup file'); await ui.see('The file was not saved. This does not count as a backup.'); expect(ui.repo.marks.lastExport).toBeFalsy(); await ui.go('home'); await ui.see('No backup yet'); ok = true; await ui.go('data'); await ui.click('Save backup file'); expect(ui.repo.marks.lastExport).toBeTruthy(); expect(ui.repo.marks.lastVerified).toBeFalsy();
    await ui.go(`clip/${r.c1.id}`); const n = names.length; await ui.click('Share'); await ui.see('Sharing is not available here, so the file was downloaded.'); expect(names).toHaveLength(n + 1);
    const before = ui.repo.list('clip').length; await ui.go('inbox'); await ui.click('Add', 0, document.querySelector('nav.nav') as HTMLElement); await ui.files('file', [file(new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 1, 2, 3]), 'tool.exe'), file(fx('anim.gif'), 'x.gif')]); await ui.see('This file type is not supported.'); await ui.click('Save'); await ui.see('There is nothing to save yet.'); expect(ui.repo.list('clip')).toHaveLength(before);
  });
  it('a failed write keeps the text, says so and offers a way out', async () => {
    const ui = await open(); await ui.click('Add', 0, document.querySelector('nav.nav') as HTMLElement); await ui.click('Note'); await act(async () => { fireEvent.change(ui.top().querySelector('textarea')!, { target: { value: 'keep me' } }); }); const c = ui.engine as unknown as { commit: unknown }, real = c.commit; c.commit = async () => { throw Object.assign(new Error('full'), { name: 'QuotaExceededError' }); }; await ui.click('Save'); await ui.see('Retry'); await ui.see('Export the draft'); expect(ui.repo.list('clip')).toHaveLength(0); expect(ui.top().querySelector('textarea')!.value).toBe('keep me'); c.commit = real; await ui.click('Retry'); expect(ui.repo.list('clip')[0]!.d.text).toBe('keep me');
  });
});
