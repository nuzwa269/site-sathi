import { beforeEach, describe, expect, it } from 'vitest';
import { makeEngine } from './env';
import { cat, file, fx, pdf } from './fx';
import { Repo } from '../src/domain/repo';
import { directClient } from '../src/storage/client';
import * as ops from '../src/domain/ops';
import * as com from '../src/domain/commerce';
import { compute, emptyInputs, type Inputs, lineCost, tool } from '../src/domain/calc';
import * as ws from '../src/domain/workshop';
import { admitFiles, type Admitted } from '../src/media/admit';
import { decStr, ratFrom } from '../src/core/rational';
import type { CutPart, Order, Row, Txn } from '../src/core/schema';

let repo: Repo; let P: Row<'project'>;
const adm = async (b: Uint8Array, n = 'f'): Promise<Admitted> => (await admitFiles([file(b, n)])).admitted[0]!;
const go = async <T>(f: (t: ReturnType<Repo['tx']>) => T): Promise<T> => { const t = repo.tx(); const r = f(t); await t.commit(); return r; };
const newProject = (n: string) => go((t) => t.create('project', { number: repo.nextNumber('P'), title: n, trade: 'mixed', status: 'active', site: '', currency: 'PKR' }));
beforeEach(async () => { const { engine } = await makeEngine('sqlite'); repo = new Repo(directClient(engine)); await repo.load(); P = await newProject('House 07'); });
const inputs = (k: string, fields: Record<string, string>, groups: Record<string, Record<string, string>[]> = {}): Inputs => { const e = emptyInputs(tool(k), 'mm', 'm2'); return { ...e, fields: { ...e.fields, ...fields }, groups: { ...Object.fromEntries(Object.keys(e.groups).map((g) => [g, []])), ...groups } }; };

describe('clips and trash', () => {
  it('T04 note saved without a project keeps its identity when assigned', async () => {
    const c = await go((t) => ops.addTextClip(t, 'Use soft-close hinges')); expect(ops.linksOf(repo, c.id)).toHaveLength(0);
    await go((t) => ops.assign(repo, t, [c.id], { projectId: P.id })); await go((t) => ops.assign(repo, t, [c.id], { projectId: P.id }));
    expect(repo.list('clip').map((x) => x.id)).toEqual([c.id]); expect(ops.linksOf(repo, c.id)).toHaveLength(1);
  });
  it('T06 bulk trash leaves protected clips, can be undone and restored', async () => {
    const cs = await go((t) => ['a', 'b', 'c'].map((x) => ops.addTextClip(t, x))); await go((t) => t.update('clip', cs[1]!.id, { protected: true }));
    const t = repo.tx(); const r = ops.trashClips(repo, t, cs.map((c) => c.id)); expect(r).toEqual({ moved: 2, kept: [cs[1]!.id] }); const undo = await t.commit();
    expect(repo.list('clip')).toHaveLength(1); await undo(); expect(repo.list('clip')).toHaveLength(3); expect(() => repo.tx().trash(cs[1]!.id)).toThrow('protected');
  });
  it('T07 one image in two projects', async () => {
    const p2 = await newProject('Other'); const a = await adm(fx('plain.jpg')); const c = await go((t) => { const c = ops.addFileClip(t, a, { target: { projectId: P.id } }); ops.place(t, c.id, { projectId: p2.id }); return c; });
    const l = ops.linksOf(repo, c.id)[0]!; await go((t) => t.remove(l.id)); expect((await repo.asset(a.digest))!.bytes).toEqual(a.bytes); expect(ops.linksOf(repo, c.id)[0]!.d.projectId).toBe(p2.id);
    await go((t) => t.trash(c.id)); expect(await repo.asset(a.digest)).not.toBeNull(); await go((t) => ops.purge(repo, t, [c.id])); expect(await repo.asset(a.digest)).toBeNull();
  });
  it('restores to the Inbox when the project is gone', async () => { const c = await go((t) => ops.addTextClip(t, 'x', { target: { projectId: P.id } })); await go((t) => { t.trash(c.id); t.trash(P.id); }); let w = ''; await go((t) => { w = ops.restoreFromTrash(repo, t, c.id); }); expect(w).toBe('inbox'); expect(ops.linksOf(repo, c.id)).toHaveLength(0); });
  it('purge names what still depends on the record', async () => { const m = await go((t) => t.create('party', { name: 'Ali', roles: ['client'], phone: '', email: '', address: '' })); await go((t) => t.update('project', P.id, { clientId: m.id })); expect(() => ops.purge(repo, repo.tx(), [m.id])).toThrow('stillUsed'); });
  it('duplicates are detected inside a project only', async () => { const c = await go((t) => ops.addTextClip(t, 'كيل  Hinge', { target: { projectId: P.id } })); expect(ops.findDuplicate(repo, { text: 'کیل hinge' }, P.id)?.id).toBe(c.id); expect(ops.findDuplicate(repo, { text: 'کیل hinge' })).toBeUndefined(); });
  it('edits keep earlier versions', async () => { const c = await go((t) => ops.addTextClip(t, 'one')); await go((t) => t.update('clip', c.id, { text: 'two' }, 1)); expect((repo.list('history')[0]!.d.data as { text: string }).text).toBe('one'); await expect(go((t) => t.update('clip', c.id, { text: 'three' }, 1))).rejects.toMatchObject({ name: 'ConflictError' }); expect(repo.get('clip', c.id)!.d.text).toBe('two'); });
  it('classification is a suggestion', () => { expect(ops.classify('https://x.pk/a')).toBe('link'); expect(ops.classify('5 ft 7½ in')).toBe('measurement'); expect(ops.classify('Rs 4,500 per sheet')).toBe('price'); expect(ops.classify('براہ کرم سفید رنگ')).toBe('instruction'); });
});
describe('drawings and measurements', () => {
  const sheet = async () => { const f = await adm(await pdf(), 'A-02.pdf'); const d = await go((t) => t.create('drawing', { projectId: P.id, sheet: 'A-02', title: 'Kitchen' })); const rev = (label: string) => go((t) => ops.addDrawingRev(t, { projectId: P.id, drawingId: d.id, label, date: '2026-12-01', issuer: 'Architect', source: 'Email', remarks: '', file: f })); return { d, rev }; };
  it('T09 current pointer moves only by explicit issue', async () => {
    const { d, rev } = await sheet(); const cur = () => repo.get('drawing', d.id)!.d.currentRevId; const B = await rev('B'); await go((t) => ops.setDrawingStatus(repo, t, B.id, 'issued')); expect(cur()).toBe(B.id);
    const m = await go((t) => t.create('measurement', { projectId: P.id, item: 'Window', label: 'Width', dim: 'length' })); const r = (await go((t) => ops.saveMeasurementRev(repo, t, m.id, { entries: [{ label: '', raw: '1 m', unit: 'm', value: '1000' }], qty: '1', author: '', date: '', note: '', drawingRevId: B.id }))).row;
    const C = await rev('C'); expect(cur()).toBe(B.id); let n = 0; await go((t) => { n = ops.setDrawingStatus(repo, t, C.id, 'issued'); }); expect(n).toBe(1); expect(cur()).toBe(C.id); expect(repo.get('drawingRev', B.id)!.d.status).toBe('superseded'); expect(ops.openFlags(repo, r.id)[0]!.d.reason).toBe('drawingSuperseded');
    await go((t) => ops.setDrawingStatus(repo, t, C.id, 'withdrawn')); expect(cur()).toBeUndefined(); expect(repo.get('drawingRev', B.id)!.d.status).toBe('superseded'); expect(() => ops.setDrawingStatus(repo, repo.tx(), B.id, 'issued')).toThrow('reissueAsNew'); expect(() => repo.tx().update('drawingRev', B.id, { label: 'Z' })).toThrow('immutable');
  });
  it('T12 and wardrobe rules: differing widths, final, then revised', async () => {
    const m = await go((t) => t.create('measurement', { projectId: P.id, item: 'Wardrobe opening', label: 'Width', dim: 'length' })); const E = (l: string, raw: string) => { const e = ops.parseEntry(l, raw, 'length', 'mm'); if ('error' in e) throw new Error(e.error); return e; };
    const save = (...raw: string[]) => go((t) => ops.saveMeasurementRev(repo, t, m.id, { entries: raw.map((r, i) => E(['Top', 'Center', 'Bottom'][i]!, r)), qty: '1', author: 'N', date: '2026-12-01', note: '' }));
    const a = (await save('2400', '2396', '')).row; expect(() => ops.finalizeMeasurement(repo.tx(), a.id)).toThrow('missingDimension'); const b = (await save('2400', '2396', '2398')).row; expect(() => ops.finalizeMeasurement(repo.tx(), b.id)).toThrow('needWorking');
    await go((t) => ops.finalizeMeasurement(t, b.id, { raw: '2396', unit: 'mm', value: '2396', reason: 'smallest reading' })); const part: CutPart = { ...basePart, measurementRevId: b.id };
    const cl = await go((t) => t.create('cutlist', { projectId: P.id, title: 'W-14', parts: [part], edgeConfirmed: true, offcuts: [], no: 1, issuedRevIds: [] })); const iss = await go((t) => ws.issueCutlist(repo, t, cl.id, 'mm'));
    const es = await go((t) => t.create('estimate', { projectId: P.id, tool: 'timber', formula: 1, title: 'x', finish: '', inputs: {}, result: {}, sources: [b.id], status: 'current' }));
    const f = await save('2410', '2410', '2410'); expect(f.flags).toBe(2); expect(ops.openFlags(repo, cl.id)).toHaveLength(1); expect(ops.openFlags(repo, es.id)).toHaveLength(1);
    expect(repo.get('cutlistRev', iss.id)!.d.snapshot).toMatchObject({ parts: [{ measurementRevId: b.id }] }); expect(repo.get('measurementRev', b.id)!.d.working!.value).toBe('2396'); expect(() => ws.issueCutlist(repo, repo.tx(), cl.id, 'mm')).toThrow('measurementNotFinal');
  });
});
const basePart: CutPart = { id: 'p1', assembly: 'Carcass', name: 'Side', length: '2100', width: '580', thickness: '18', count: 2, stock: 'Ply', finish: 'Oak', edges: { l1: '2', l2: '', w1: '', w2: '' }, allowL: '', allowW: '', edgeMode: 'deduct', grain: 'length', rotate: false, machining: '' };
describe('estimating', () => {
  it('T24 tile', () => { const r = compute('tile', inputs('tile', { area: '17', waste: '10', cover: '1.5' })); expect(decStr(ratFrom(r.lines[0]!.qty))).toBe('18.7'); expect(r.lines[0]!.purchase).toEqual({ count: '13', unit: 'box' }); expect(r.steps.map((s) => s.value)).toContain('13'); expect(lineCost(r.lines[0]!, 250000)).toBe(3250000); expect(lineCost(r.lines[0]!, undefined)).toBeNull(); });
  it('area with openings, negative refused, overlap confirmed', () => { const g = { faces: [{ l: '5000', w: '3000', n: '1' }], openings: [{ l: '1000', w: '2000', n: '1' }] }; expect(() => compute('area', inputs('area', {}, g))).toThrow('confirmOverlap'); const r = compute('area', inputs('area', { noOverlap: 'yes', thickness: '12' }, g)); expect(decStr(ratFrom(r.lines[0]!.qty))).toBe('13'); expect(decStr(ratFrom(r.lines[1]!.qty))).toBe('0.156'); expect(() => compute('area', inputs('area', { noOverlap: 'yes' }, { ...g, openings: [{ l: '9000', w: '3000', n: '1' }] }))).toThrow('negativeArea'); });
  it('paint: 40 m² × 2 ÷ 10 = 8 L, +5% = 8.4 L, 3 packs of 4 L; primer apart', () => { const r = compute('paint', inputs('paint', { area: '40', coats: '2', cover: '10', waste: '5', pack: '4', pCoats: '1', pCover: '8', pPack: '1' })); expect(r.lines.map((l) => [l.label, decStr(ratFrom(l.qty)), l.purchase!.count])).toEqual([['Paint', '8.4', '3'], ['Primer', '5.25', '6']]); });
  it('concrete, excavation and fill stay distinct', () => { const v = (kind: string) => ({ kind, l: '2000', w: '1000', d: '500', n: '3' }); const r = compute('volume', inputs('volume', { waste: '10' }, { pours: [v('excavation'), v('concrete')] })); expect(r.lines.map((l) => [l.label, decStr(ratFrom(l.qty))])).toEqual([['Excavation', '3'], ['Ordered concrete', '3.3']]); });
  it('missing yield blocks', () => { const y = (yieldV: string) => compute('yield', inputs('yield', { area: '10', yieldSource: 'site trial' }, { items: [{ name: 'Bricks', yield: yieldV, unit: 'pc', waste: '5', pack: '1' }] })); expect(() => y('')).toThrow('missingYield'); expect(y('50').lines[0]!.purchase!.count).toBe('525'); });
  it('steel 12 m × 10 × 0.888 = 106.56 kg', () => { const r = compute('steel', inputs('steel', { waste: '0', massSource: 'mill sheet' }, { bars: [{ name: 'M1', l: '12 m', n: '10', mass: '0.888' }] })); expect(decStr(ratFrom(r.lines[0]!.qty))).toBe('106.56'); });
  it('timber volume and face area are separate', () => { const r = compute('timber', inputs('timber', { waste: '0' }, { parts: [{ name: 'Leaf', l: '2000', w: '900', t: '40', n: '2' }] })); expect(r.lines.map((l) => [l.unit, decStr(ratFrom(l.qty))])).toEqual([['m3', '0.144'], ['m2', '3.6']]); });
  it('fabric: 1400 roll, 600 wide, 2 across, repeat 640', () => { const r = compute('fabric', inputs('fabric', { roll: '1400', seam: '10', repeat: '640', waste: '0' }, { pieces: [{ name: 'Seat', l: '700', w: '600', n: '5', dir: 'fixed' }] })); expect(decStr(ratFrom(r.lines[0]!.qty))).toBe('3840'); expect(r.lines[1]!.lowerBound).toBe(true); expect(() => compute('fabric', inputs('fabric', { roll: '500', seam: '0', waste: '0' }, { pieces: [{ name: 'S', l: '700', w: '600', n: '1', dir: 'fixed' }] }))).toThrow('widerThanRoll'); });
  it('cabinet: running length is not area', () => { const r = compute('cabinet', inputs('cabinet', { waste: '0' }, { parts: [{ name: 'Door', l: '700', w: '400', faces: '2', n: '2' }], edges: [{ name: 'Edge', l: '2200', n: '2' }], fittings: [{ name: 'Hinge', n: '4', unit: 'pc' }] })); expect(r.lines.map((l) => [decStr(ratFrom(l.qty)), l.unit])).toEqual([['1.12', 'm2'], ['4400', 'mm'], ['4', 'pc']]); });
});
describe('quotes and money', () => {
  const L = (cost: number, qty = '1', group: 'line' | 'charge' = 'line') => ({ id: 'a' + cost + qty, description: 'x', qty, unit: 'pc', cost, group });
  it('T26 order of operations', () => { const t = com.quoteTotals({ lines: [L(10000)], markupPct: '20', discount: 1000, taxPct: '5' }); expect(t).toMatchObject({ cost: 10000, markup: 2000, taxable: 11000, tax: 550, total: 11550, margin: '9.09' }); });
  it('line rounding is half-up and shown lines add up', () => { expect(com.lineAmount('0.5', 5)).toBe(3); expect(com.lineAmount('1/3', 100)).toBe(33); const d = { ...com.newDraft(repo, P.id), lines: [L(3333), L(3333, '2'), L(1)], markupPct: '12.5' }; expect(com.sellingLines(d).reduce((n, l) => n + l.amount, 0)).toBe(com.quoteTotals(d).beforeDiscount); });
  it('T25 issued quote and its rates do not move', async () => {
    const mat = await go((t) => t.create('material', { name: 'Ply', category: 'Plywood', grade: '', brand: '', thickness: '', packSize: '', unit: 'sheet', color: '', notes: '' })); const rate = (price: number, date: string) => go((t) => t.create('rate', { materialId: mat.id, price, currency: 'PKR', unit: 'sheet', pack: '1', packUnit: 'sheet', grade: '', brand: '', dimensions: '', tax: 'unknown', transport: 'unknown', date, source: '' })); await rate(500000, '2026-12-01');
    const q = await go((t) => t.create('quote', { projectId: P.id, number: repo.nextNumber('Q'), revIds: [], draft: { ...com.newDraft(repo, P.id), lines: [L(com.latestRate(repo, mat.id)!.d.price)] } })); const r = await go((t) => com.issueQuote(repo, t, q.id, false)); const before = JSON.stringify(repo.get('quoteRev', r.id)!.d);
    await rate(900000, '2026-12-20'); expect(com.latestRate(repo, mat.id)!.d.price).toBe(900000); expect(JSON.stringify(repo.get('quoteRev', r.id)!.d)).toBe(before); expect(() => repo.tx().update('quoteRev', r.id, { no: 9 })).toThrow('immutable');
    const r2 = await go((t) => com.issueQuote(repo, t, q.id, true)); expect(repo.get('quoteRev', r.id)!.d.superseded).toBe(true); expect(() => com.acceptQuote(repo, repo.tx(), q.id, r.id, { date: '', by: '', evidence: '' })).toThrow('supersededOffer'); void r2;
  });
  const T = (o: Partial<Txn>): Txn => ({ projectId: P.id, kind: 'receipt', amount: 1, currency: 'PKR', date: '2026-12-01', category: '', method: '', reference: '', note: '', ...o });
  it('T27 balance and cash stay apart', async () => {
    const q = await go((t) => t.create('quote', { projectId: P.id, number: 'Q-1', revIds: [], draft: { ...com.newDraft(repo, P.id), lines: [L(100000000)] } })); const r = await go((t) => com.issueQuote(repo, t, q.id, false)); await go((t) => com.acceptQuote(repo, t, q.id, r.id, { date: '2026-12-01', by: 'Client', evidence: 'signed' }));
    await go((t) => com.addTxn(repo, t, T({ amount: 60000000 }))); await go((t) => com.addTxn(repo, t, T({ kind: 'expense', amount: 51000000 }))); expect(com.moneySummary(repo, P.id)).toMatchObject({ contract: 100000000, balance: 40000000, netCash: 9000000 });
    await go((t) => com.addTxn(repo, t, T({ amount: 45000000 }))); expect(com.moneySummary(repo, P.id).balance).toBe(-5000000); expect(() => com.addTxn(repo, repo.tx(), T({ currency: 'USD' }))).toThrow('mixedCurrency');
  });
  it('T28 a settlement is not a second cost', async () => {
    const b = await go((t) => com.addTxn(repo, t, T({ kind: 'bill', amount: 100000 }))); expect(com.moneySummary(repo, P.id)).toMatchObject({ costs: 100000, cashPaid: 0, owed: 100000 }); expect(() => com.addTxn(repo, repo.tx(), T({ kind: 'settlement', billId: b.id, amount: 100001 }))).toThrow('overSettlement');
    await go((t) => com.addTxn(repo, t, T({ kind: 'settlement', billId: b.id, amount: 100000 }))); expect(com.moneySummary(repo, P.id)).toMatchObject({ costs: 100000, cashPaid: 100000, owed: 0 }); expect(() => ops.reverse(repo, repo.tx(), 'txn', b.id, '')).toThrow('hasSettlement');
  });
  it('T29 deliveries', async () => {
    const o = await go((t) => t.create('order', { projectId: P.id, number: 'W-14', title: 'Wardrobe', stage: 'ready', stages: ops.STAGES, currency: 'PKR', log: [], lines: [{ id: 'l1', piece: 'Door', qty: 5, finish: '', needsMeasure: false, notes: '', status: 'open' }] } as Order));
    const dl = (n: number) => ({ date: '2026-12-02', lines: [{ lineId: 'l1', delivered: n, accepted: n, defects: '' }], by: '', acknowledgement: '', note: '' }); const d = await go((t) => ops.recordDelivery(repo, t, o.id, dl(2))); expect(ops.fulfilment(repo, o)[0]!.outstanding).toBe(3); await go((t) => com.addTxn(repo, t, T({ amount: 500 }))); expect(ops.fulfilment(repo, o)[0]!.outstanding).toBe(3);
    expect(() => ops.recordDelivery(repo, repo.tx(), o.id, dl(4))).toThrow('overDelivery'); await go((t) => ops.reverse(repo, t, 'delivery', d.id, 'wrong')); expect(ops.fulfilment(repo, o)[0]!.outstanding).toBe(5);
  });
  it('production needs verified dimensions and approval; later changes ask for review', async () => {
    const o = await go((t) => t.create('order', { projectId: P.id, number: 'W-1', title: 'W', stage: 'inquiry', stages: ops.STAGES, currency: 'PKR', log: [], lines: [{ id: 'l1', piece: 'Door', qty: 1, finish: '', needsMeasure: true, notes: '', status: 'open' }] } as Order)); expect(ops.stageBlockers(repo, o, 'production')).toEqual(['Door', 'approval']);
    await go((t) => ops.saveOrder(repo, t, o.id, { approval: { date: '', by: 'C', scope: 'all', evidence: 'x', linesHash: ops.orderHash(o.d) } })); await go((t) => ops.saveOrder(repo, t, o.id, { lines: [{ ...o.d.lines[0]!, qty: 2 }] })); expect(ops.openFlags(repo, o.id)[0]!.d.reason).toBe('changedAfterApproval');
  });
});
describe('cutting and layouts', () => {
  const st = (o: Partial<ws.Stock> = {}): ws.Stock => ({ id: 's', name: 'Ply', length: '2440', width: '1220', count: 2, trim: '0', grain: 'length', ...o }); const mk = (o: Partial<CutPart>): CutPart => ({ ...basePart, edges: { l1: '', l2: '', w1: '', w2: '' }, edgeMode: 'none', ...o });
  it('edging changes the saw size, not the finished size', () => { const s = ws.sawSize(basePart, 'mm'); expect([decStr(s.finL), decStr(s.finW), decStr(s.sawL), decStr(s.sawW)]).toEqual(['2100', '580', '2100', '578']); });
  it('T30 kerf', () => { const list = ws.pieces([mk({ length: '500', width: '500', count: 2, grain: 'none' })], 'mm'); const r = ws.nest('g', list, [st({ length: '1000', width: '500', count: 1, grain: 'none' })], '3'); expect(r.placed).toHaveLength(1); expect(r.unplaced).toEqual([expect.objectContaining({ reason: 'noStock' })]); expect(ws.validateLayout(r, list)[0]).toMatch(/^missing/);
    const forced = { ...r, placed: [r.placed[0]!, { ...r.placed[0]!, key: list[1]!.key, x: '500' }], unplaced: [] }; expect(ws.validateLayout(forced, list)[0]).toMatch(/^overlap/); const r0 = ws.nest('g', list, [st({ length: '1003', width: '500', count: 1, grain: 'none' })], '3'); expect(ws.validateLayout(r0, list)).toEqual([]); });
  it('T31 grain-locked part cannot turn', () => { const list = ws.pieces([mk({ length: '1200', width: '2000', count: 1, grain: 'length', rotate: true })], 'mm'); const r = ws.nest('g', list, [st()], '3'); expect(r.unplaced[0]!.reason).toBe('tooBig'); const s = st(); const forced: ws.LayoutResult = { ...r, sheets: [{ stockId: 's', name: '', length: s.length, width: s.width, trim: '0', grain: 'length' }], placed: [{ key: list[0]!.key, partId: 'p1', name: '', sheet: 0, x: '0', y: '0', l: '2000', w: '1200', rotated: true }] }; expect(ws.validateLayout(forced, list)).toEqual([expect.stringMatching(/^grain/)]); });
  it('every generated layout passes the independent check', () => {
    let seed = 7; const R = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    for (let k = 0; k < 40; k++) { const parts = Array.from({ length: 6 }, (_, i) => mk({ id: `p${i}`, name: `p${i}`, length: `${200 + R(1500)}`, width: `${100 + R(900)}`, count: 1 + R(4), grain: (['none', 'length', 'width'] as const)[R(3)]!, rotate: R(2) === 1 })); const list = ws.pieces(parts, 'mm'); const r = ws.nest('g', list, [st({ count: 60, trim: '10', grain: (['none', 'length'] as const)[R(2)]! })], '3.2'); const bad = ws.validateLayout(r, list).filter((b) => !b.startsWith('missing')); expect(bad).toEqual([]); expect(r.placed.length + r.unplaced.length).toBe(list.length); }
  });
});
void cat;
