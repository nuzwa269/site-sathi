import { describe, expect, it } from 'vitest';
import { asset, makeEngine } from './env';
import { fx } from './fx';
import { directClient } from '../src/storage/client';
import { Repo, type Tx } from '../src/domain/repo';
import type { Clash, Row, Tomb } from '../src/core/schema';
import type { RecType } from '../src/core/id';
import { addDrawingRev, addTextClip, applyTrade, purge, restoreFromTrash, reverse, saveMeasurementRev, setDrawingStatus } from '../src/domain/ops';
import { addEmployee, setMark } from '../src/domain/staff';
import { canonical } from '../src/core/hash';
import { validateRows } from '../src/backup/validate';
import { assetsOf } from '../src/backup/scope';
import { covers, stableId } from '../src/sync/merge';
import { isId } from '../src/core/id';
import { PackError, readPack } from '../src/sync/pack';

const X = { kind: 'phone' as const, name: 'x' };
/** One device: the real storage engine with its own data. */
export async function device(adapter: 'sqlite' | 'idb' = 'sqlite') {
  const e = await makeEngine(adapter), client = directClient(e.engine), repo = new Repo(client); await repo.load();
  return { ...e, client, repo, pack: async () => (await client.syncPack(X)).bytes, take: (b: Uint8Array, join = false) => client.syncMerge(b, join), do: async <T,>(f: (tx: Tx) => T) => { const tx = repo.tx(), r = f(tx); await tx.commit(); return r; } };
}
type Dev = Awaited<ReturnType<typeof device>>;
/** Both read the other's file until nothing changes. */
const exchange = async (a: Dev, b: Dev) => { for (let i = 0; i < 3; i++) { const pa = await a.pack(), pb = await b.pack(); await a.take(pb); await b.take(pa); } };
const inOrder = async (a: Dev, b: Dev) => { for (let i = 0; i < 2; i++) { await a.take(await b.pack()); await b.take(await a.pack()); } };
const content = (d: Dev) => canonical([...d.repo.rows.values()].filter((r) => r.type !== 'settings' && r.type !== 'tomb').map((r) => [r.id, !!r.deletedAt, r.d, r.v]).sort((x, y) => (x[0]! < y[0]! ? -1 : 1)));
const diff = (a: Dev, b: Dev) => { const x = JSON.parse(content(a)) as unknown[][], y = new Map((JSON.parse(content(b)) as unknown[][]).map((r) => [r[0], canonical(r)])); const o: string[] = []; for (const r of x) { if (y.get(r[0]) !== canonical(r)) o.push(`A ${canonical(r)}`, `B ${y.get(r[0])}`); y.delete(r[0]); } return [...o, ...[...y.values()].map((r) => `only B ${r}`)].slice(0, 6); };
const same = (a: Dev, b: Dev) => { expect(diff(a, b)).toEqual([]); for (const d of [a, b]) expect(validateRows([...d.repo.rows.values()], assetsOf([...d.repo.rows.values()]))).toEqual([]); };
const clashes = (d: Dev) => d.repo.list('clash').map((c) => c.d as Clash);
const project = (tx: Tx, repo: Repo, title: string) => tx.create('project', { number: repo.nextNumber('P'), title, trade: 'mixed', status: 'active', site: '', currency: 'PKR' });
async function pair(o: { trade?: boolean } = {}) { const a = await device(), b = await device(); if (o.trade) { await a.do((x) => applyTrade(a.repo, x, 'construction', { setupDone: true })); await b.do((x) => applyTrade(b.repo, x, 'construction', { setupDone: true })); } const p = await a.do((x) => project(x, a.repo, 'TEST House')); await b.take(await a.pack(), true); await a.take(await b.pack(), true); return { a, b, p }; }

describe('two devices', () => {
  it('new, changed, trashed and permanently deleted records travel both ways', async () => {
    const { a, b, p } = await pair({ trade: true }); same(a, b); const c1 = await a.do((x) => addTextClip(x, 'from the phone', { target: { projectId: p.id } })), c2 = await b.do((x) => addTextClip(x, 'from the computer', { target: { projectId: p.id } })); await exchange(a, b); same(a, b); expect(a.repo.live('clip', c2.id)).toBeTruthy(); expect(b.repo.live('clip', c1.id)).toBeTruthy();
    await b.do((x) => x.update('clip', c1.id, { text: 'better' })); await exchange(a, b); expect(a.repo.get('clip', c1.id)!.d.text).toBe('better'); await a.do((x) => x.trash(c1.id)); await exchange(a, b); expect(b.repo.get('clip', c1.id)!.deletedAt).toBeTruthy(); await b.do((x) => purge(b.repo, x, [c1.id])); await exchange(a, b); expect(a.repo.rows.has(c1.id)).toBe(false); expect([...a.repo.rows.values()].filter((r) => r.type === 'history' && (r.d as { targetId: string }).targetId === c1.id)).toEqual([]); same(a, b); expect(clashes(a)).toEqual([]);
  });
  it('a change that is taken back stays taken back: there, back, and there again', async () => { const { a, b, p } = await pair(); for (const s of ['onHold', 'active', 'onHold', 'active'] as const) { await a.do((x) => x.update('project', p.id, { status: s })); await b.take(await a.pack()); await a.take(await b.pack()); expect([a, b].map((d) => d.repo.get('project', p.id)!.d.status)).toEqual([s, s]); } expect(clashes(a)).toEqual([]); same(a, b); });
  it.each([['at the same time', exchange], ['one after the other', inOrder]])('the same record changed on both, joined %s: the later one counts, the other is kept, on both devices alike', async (_n, sync) => {
    const { a, b, p } = await pair(); await a.do((x) => x.update('project', p.id, { site: 'phone street' })); await new Promise((r) => setTimeout(r, 5)); await b.do((x) => x.update('project', p.id, { title: 'TEST Villa' })); await sync(a, b); same(a, b);
    for (const d of [a, b]) { expect(d.repo.get('project', p.id)!.d.title).toBe('TEST Villa'); expect(clashes(d)).toHaveLength(1); expect(clashes(d)[0]).toMatchObject({ kind: 'edited', targetId: p.id, other: { d: { site: 'phone street', title: 'TEST House' }, deleted: false } }); }
    await a.do((x) => x.update('project', p.id, { site: 'phone street' })); await sync(a, b); same(a, b); expect(b.repo.get('project', p.id)!.d).toMatchObject({ site: 'phone street', title: 'TEST Villa' }); expect(clashes(b)).toHaveLength(1);
  });
  it('a record in the trash on one side and changed on the other stays live, and the person is told', async () => { const { a, b, p } = await pair(); await a.do((x) => x.update('project', p.id, { site: 'new' })); await new Promise((r) => setTimeout(r, 5)); await b.do((x) => x.trash(p.id)); await exchange(a, b); same(a, b); expect(b.repo.live('project', p.id)!.d.site).toBe('new'); expect(clashes(b)[0]).toMatchObject({ kind: 'edited', other: { deleted: true } }); });
  it('deleted for good on one side, changed on the other: it stays, and the person is told', async () => { const { a, b, p } = await pair(); await a.do((x) => x.update('project', p.id, { site: 'still needed' })); await b.do((x) => purge(b.repo, x, [p.id])); await exchange(a, b); same(a, b); expect(b.repo.live('project', p.id)!.d.site).toBe('still needed'); expect(clashes(a)).toMatchObject([{ kind: 'kept', targetId: p.id }]); expect([...a.repo.rows.values()].some((r) => r.type === 'tomb')).toBe(false); await a.do((x) => purge(a.repo, x, [p.id])); await exchange(a, b); expect(b.repo.rows.has(p.id)).toBe(false); same(a, b); });
  it.each([['at the same time', exchange], ['one after the other', inOrder]])('a project deleted for good while the other device added to it comes back with the new work, joined %s', async (_n, sync) => { const { a, b, p } = await pair(); const client = await a.do((x) => { const c = x.create('party', { name: 'TEST Client', roles: ['client'], phone: '', email: '', address: '' }); x.update('project', p.id, { clientId: c.id }); return c; }); await exchange(a, b); await b.do((x) => { purge(b.repo, x, [p.id]); }); await b.do((x) => purge(b.repo, x, [client.id])); const c = await a.do((x) => addTextClip(x, 'written in the field', { target: { projectId: p.id } })); await sync(a, b); same(a, b); for (const d of [a, b]) { expect(d.repo.live('project', p.id)).toBeTruthy(); expect(d.repo.live('party', client.id)).toBeTruthy(); expect(d.repo.live('clip', c.id)).toBeTruthy(); expect(clashes(d).some((x) => x.kind === 'kept' && x.targetId === p.id)).toBe(true); } });
  it('numbers given out twice are told apart, but an issued quotation keeps its number', async () => {
    const { a, b, p } = await pair(); const qd = { title: 'q', clientName: '', reference: '', issueDate: '', expiryDate: '', currency: 'PKR', scope: '', lines: [], markupPct: '0', discount: 0, taxPct: '0', taxName: '', exclusions: '', delivery: '', paymentTerms: '', warranty: '', docLang: 'en' as const, showLogo: false, showPrices: false };
    const pa = await a.do((x) => project(x, a.repo, 'TEST A')), qa = await a.do((x) => x.create('quote', { projectId: p.id, number: 'Q-001', draft: qd, revIds: [] })); await new Promise((r) => setTimeout(r, 5));
    const pb = await b.do((x) => project(x, b.repo, 'TEST B')), qb = await b.do((x) => { const q = x.create('quote', { projectId: p.id, number: 'Q-001', draft: qd, revIds: [] }); const r = x.create('quoteRev', { projectId: p.id, quoteId: q.id, no: 1, issuedAt: '2026-12-25', draft: qd, business: { name: '', phone: '', address: '', email: '' }, totals: {} }); return x.update('quote', q.id, { revIds: [r.id] }); });
    expect(pa.d.number).toBe(pb.d.number); await exchange(a, b); same(a, b); expect(a.repo.get('project', pa.id)!.d.number).toBe('P-002'); expect(a.repo.get('project', pb.id)!.d.number).toBe('P-002-2'); expect(a.repo.get('quote', qb.id)!.d.number).toBe('Q-001'); expect(a.repo.get('quote', qa.id)!.d.number).toBe('Q-001-2'); expect(clashes(b).filter((c) => c.kind === 'number')).toHaveLength(2);
  });
  it('one sheet issued on both devices ends with one issued revision, one measurement with one current revision', async () => {
    const { a, b, p } = await pair(); const f = { ...(await asset(fx('a.png'))), kind: 'png', image: true, ext: 'png', name: 'a.png', size: 1, stillOnly: false } as never;
    const dw = await a.do((x) => x.create('drawing', { projectId: p.id, sheet: 'A-1', title: 'Plan' })), m = await a.do((x) => x.create('measurement', { projectId: p.id, item: 'Door', label: 'width', dim: 'length' })); await exchange(a, b);
    const rev = (d: Dev, label: string) => d.do((x) => { const r = addDrawingRev(x, { projectId: p.id, drawingId: dw.id, label, date: '2026-12-25', issuer: '', source: '', remarks: '', file: f }); return r; }); const ra = await rev(a, 'A'), rb = await rev(b, 'B'); await a.do((x) => setDrawingStatus(a.repo, x, ra.id, 'issued')); await b.do((x) => setDrawingStatus(b.repo, x, rb.id, 'issued'));
    const mr = (d: Dev) => d.do((x) => saveMeasurementRev(d.repo, x, m.id, { entries: [], qty: '1', author: '', date: '2026-12-25', note: '' })); await mr(a); await mr(b); await exchange(a, b); same(a, b);
    expect(a.repo.list('drawingRev').filter((r) => r.d.status === 'issued').map((r) => r.id)).toEqual([a.repo.get('drawing', dw.id)!.d.currentRevId]); expect(clashes(a).some((c) => c.kind === 'twice')).toBe(true); expect(a.repo.list('measurementRev').filter((r) => r.d.status !== 'superseded')).toHaveLength(1);
  });
  it('a payment reversed on both devices is taken back once', async () => { const { a, b, p } = await pair(); const t = await a.do((x) => x.create('txn', { projectId: p.id, kind: 'expense', amount: 500, currency: 'PKR', date: '2026-12-25', category: '', method: '', reference: '', note: '' })); await exchange(a, b); await a.do((x) => reverse(a.repo, x, 'txn', t.id, 'a')); await b.do((x) => reverse(b.repo, x, 'txn', t.id, 'b')); await exchange(a, b); same(a, b); const live = a.repo.list('txn').filter((x) => x.d.reversalOf === t.id); expect(live).toHaveLength(1); expect(a.repo.get('txn', t.id)!.d.reversedBy).toBe(live[0]!.id); });
  it('attendance marked on both devices is one mark for the day', async () => { const { a, b } = await pair(); const e = await a.do((x) => addEmployee(x, { name: 'TEST Worker', work: '', phone: '', from: '2026-12-01', currency: 'PKR', pay: { basis: 'daily', rate: 1000, cut: true }, note: '' } as never)); await exchange(a, b); await a.do((x) => setMark(a.repo, x, e.id, '2026-12-20', 'present')); await b.do((x) => setMark(b.repo, x, e.id, '2026-12-20', 'present')); await exchange(a, b); expect(a.repo.list('attendance')).toHaveLength(1); expect(clashes(a)).toEqual([]); await a.do((x) => setMark(a.repo, x, e.id, '2026-12-20', 'half')); await new Promise((r) => setTimeout(r, 5)); await b.do((x) => setMark(b.repo, x, e.id, '2026-12-20', 'absent')); await exchange(a, b); same(a, b); expect(a.repo.list('attendance')[0]!.d.mark).toBe('absent'); expect(clashes(b)).toHaveLength(1); });
  it('settings: business details are shared, language and text size belong to the device', async () => {
    const { a, b } = await pair(); await a.do((x) => x.settings({ setupDone: true, lang: 'ur', business: { name: 'TEST Builders', phone: '', address: '', email: '' } })); await b.take(await a.pack()); expect(b.repo.settings).toMatchObject({ lang: 'ur', setupDone: true, business: { name: 'TEST Builders' } }); await b.do((x) => x.settings({ lang: 'en', textSize: 130 })); await exchange(a, b); expect(a.repo.settings).toMatchObject({ lang: 'ur', textSize: 100 }); expect(b.repo.settings.lang).toBe('en');
    await a.do((x) => x.settings({ business: { name: 'TEST One', phone: '', address: '', email: '' } })); await new Promise((r) => setTimeout(r, 5)); await b.do((x) => x.settings({ business: { name: 'TEST Two', phone: '', address: '', email: '' }, currency: 'USD' })); await exchange(a, b); expect(a.repo.settings.business.name).toBe('TEST Two'); expect(b.repo.settings.business.name).toBe('TEST Two'); expect(a.repo.settings.currency).toBe('USD'); expect(clashes(a)).toMatchObject([{ targetType: 'settings', other: { d: { business: { name: 'TEST One' } } } }]); expect(content(a)).toBe(content(b)); const n = a.repo.rows.size; await exchange(a, b); expect(a.repo.rows.size).toBe(n);
  });
  it('first joining when both devices already hold data: everything from both is there', async () => { const a = await device(), b = await device('idb'); await a.do((x) => { applyTrade(a.repo, x, 'mixed', { setupDone: true }); return project(x, a.repo, 'TEST Phone'); }); await b.do((x) => { applyTrade(b.repo, x, 'mixed', { setupDone: true }); return project(x, b.repo, 'TEST Computer'); }); await a.take(await b.pack(), true); await b.take(await a.pack(), true); await exchange(a, b); same(a, b); expect(b.repo.list('project').map((p) => `${p.d.number} ${p.d.title}`).sort()).toHaveLength(2); expect(new Set(b.repo.list('project').map((p) => p.d.number)).size).toBe(2); expect(b.repo.list('folder')).toHaveLength(a.repo.list('folder').length); });
  it('the same backup file opened on both devices joins without doubles and without questions', async () => { const { a, p } = await pair(); await a.do((x) => addTextClip(x, 'n', { target: { projectId: p.id } })); const { blob } = await a.client.exportFile({ kind: 'full' }, 'x'); const c = await device(), d = await device(); for (const y of [c, d]) { const i = await y.client.inspect(blob, 'x'); await y.client.restore(i.token, 'x'); await y.repo.load(); } await c.take(await d.pack(), true); await d.take(await c.pack(), true); await exchange(c, d); same(c, d); expect(c.repo.rows.size).toBe(a.repo.rows.size); expect(clashes(c)).toEqual([]); });
  it('a restored backup brings a deleted record back on both devices, and newer work is not lost', async () => {
    const { a, b, p } = await pair(); const { blob } = await a.client.exportFile({ kind: 'full' }, 'x'); await a.do((x) => purge(a.repo, x, [p.id])); const q = await b.do((x) => project(x, b.repo, 'TEST Later')); await exchange(a, b); expect(b.repo.rows.has(p.id)).toBe(false); const old = (await a.client.syncState()).dev;
    const i = await a.client.inspect(blob, 'x'); await a.client.restore(i.token, 'x'); await a.repo.load(); const s = await a.client.syncState(); expect(s.dev).not.toBe(old); expect(a.repo.live('project', p.id)).toBeTruthy(); await a.take(await b.pack(), true); await exchange(a, b); same(a, b); expect(b.repo.live('project', p.id)).toBeTruthy(); expect(b.repo.live('project', q.id)).toBeTruthy();
  });
  it('a replaced phone starts from the computer\'s file', async () => { const { a, b, p } = await pair(); await exchange(a, b); const c = await device(); await c.take(await b.pack(), true); await b.take(await c.pack()); expect(c.repo.live('project', p.id)).toBeTruthy(); await c.do((x) => x.update('project', p.id, { site: 'new phone' })); await b.take(await c.pack()); expect(b.repo.get('project', p.id)!.d.site).toBe('new phone'); await b.take(await a.pack()); expect(b.repo.get('project', p.id)!.d.site).toBe('new phone'); });
});

describe('the file', () => {
  it('cut, changed or foreign files are refused and change nothing; a newer one asks for an update', async () => {
    const { a, b } = await pair(); await a.do((x) => project(x, a.repo, 'TEST New')); const good = await a.pack(), before = content(b); const flip = good.slice(); flip[good.length - 9]! ^= 1; const head = good.slice(); head[20]! ^= 1;
    for (const bad of [new Uint8Array(), good.slice(0, 50), good.slice(0, -1), flip, head, new TextEncoder().encode('<html>')]) await expect(b.take(bad)).rejects.toMatchObject({ name: 'PackError', code: 'damaged' }); expect(content(b)).toBe(before);
    await expect(readPack(good, 0)).rejects.toMatchObject({ code: 'newer' }); await expect(readPack(new TextEncoder().encode(`SITESATHI2\n${'0'.repeat(80)}`), 1)).rejects.toBeInstanceOf(PackError);
  });
  it('the same id for the same event', () => { expect(stableId('clash', 'a')).toBe(stableId('clash', 'a')); expect(stableId('clash', 'a')).not.toBe(stableId('clash', 'b')); expect(isId(stableId('clash', 'x'))).toBe(true); expect(covers({ a: 2 }, { a: 1 })).toBe(true); expect(covers({ a: 2 }, { b: 1 })).toBe(false); expect(covers({}, undefined)).toBe(true); });
});

/** Random work on two or three devices that exchange files now and then, in any order. */
describe('random work', () => {
  const rng = (s: number) => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  it.each(Array.from({ length: Number(process.env.FUZZ ?? 24) }, (_, i) => i + 1 + Number(process.env.FROM ?? 0)))('run %i: all devices end alike, links hold, nothing typed disappears without a word', async (seed) => {
    const r = rng(seed * 7919), n = seed % 3 === 0 ? 3 : 2, ds: Dev[] = []; for (let i = 0; i < n; i++) ds.push(await device(seed % 2 ? 'sqlite' : 'idb')); const pick = <T,>(l: T[]) => l[Math.floor(r() * l.length)]!;
    const typed = new Map<string, Set<string>>(), purged = new Set<string>(); let k = 0;
    const act = async (d: Dev) => {
      const ps = d.repo.list('project'), cs = d.repo.list('clip'), text = `t${seed}-${++k}`; const say = (id: string) => { (typed.get(id) ?? typed.set(id, new Set()).get(id)!).add(text); };
      switch (Math.floor(r() * 10)) {
        case 0: say((await d.do((x) => project(x, d.repo, text))).id); break;
        case 1: case 2: say((await d.do((x) => addTextClip(x, text, { target: ps.length ? { projectId: pick(ps).id } : {} }))).id); break;
        case 3: case 4: if (cs.length) { const c = pick(cs); await d.do((x) => x.update('clip', c.id, { text })); say(c.id); } break;
        case 5: if (ps.length) { const p = pick(ps); await d.do((x) => x.update('project', p.id, { title: text })); say(p.id); } break;
        case 6: if (cs.length) await d.do((x) => x.trash(pick(cs).id)); break;
        case 7: { const t = d.repo.trashed().filter((y) => y.type === 'clip'); if (t.length) await d.do((x) => restoreFromTrash(d.repo, x, pick(t).id)); break; }
        case 8: { const all = [...ps, ...cs]; if (all.length) { const y = pick(all as Row[]); try { const x = d.repo.tx(); const rm = [y.id]; purge(d.repo, x, rm); await x.commit(); purged.add(y.id); } catch { /* still used */ } } break; }
        default: if (ps.length) await d.do((x) => x.create('visit', { projectId: pick(ps).id, date: '2026-12-25', progress: text, crew: null, arrivals: '', usage: '', defects: '', instructions: '', responsible: '', photos: [] }));
      }
    };
    for (let i = 0; i < 45; i++) { await act(pick(ds)); if (r() < 0.25) { const a = pick(ds), b = pick(ds); if (a !== b) { const f = await b.pack(); if (r() < 0.5) await act(b); await a.take(f); } } }
    for (let round = 0; round < 4; round++) { const files = await Promise.all(ds.map((d) => d.pack())); for (const d of ds) for (let i = 0; i < n; i++) if (ds[i] !== d) await d.take(files[i]!); }
    for (const d of ds.slice(1)) expect(diff(d, ds[0]!)).toEqual([]); const d = ds[0]!, rows = [...d.repo.rows.values()]; expect(validateRows(rows, assetsOf(rows))).toEqual([]);
    const buried = new Set(rows.filter((x) => x.type === 'tomb').map((x) => (x.d as Tomb).of)); for (const id of typed.keys()) expect(d.repo.rows.has(id) || buried.has(id), `${id} is gone without a word`).toBe(true); for (const x of rows) if ((x.d as { projectId?: string }).projectId && x.type !== 'tomb' && !['history', 'clash'].includes(x.type)) expect(d.repo.rows.has((x.d as { projectId: string }).projectId), `${x.type} without its project`).toBe(true);
    // The last text typed on every record is either in use, in its history, or offered beside it.
    const seen = canonical(rows.map((x) => x.d)); for (const [id, ts] of typed) if (d.repo.rows.has(id) && !purged.has(id)) for (const t of ts) expect(seen.includes(`"${t}"`), `${t} on ${id as RecType}`).toBe(true);
    const files = await Promise.all(ds.map((x) => x.pack())); for (const x of ds) for (const f of files) { const y = await x.take(f, false); expect([y.added, y.updated, y.removed, y.clashes]).toEqual([0, 0, 0, 0]); }
  });
});
