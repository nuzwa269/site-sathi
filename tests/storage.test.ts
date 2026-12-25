import { beforeEach, describe, expect, it } from 'vitest';
import { strToU8, zipSync, unzipSync } from 'fflate';
import { Engine } from '../src/storage/engine';
import { asset, edit, makeEngine, makeEnv, row } from './env';
import { cat, fx, motionPhoto, pdf } from './fx';
import type { Clip, Row } from '../src/core/schema';
import { contentHash } from '../src/core/schema';
import { canonical, sha256 } from '../src/core/hash';
import { newId } from '../src/core/id';
import { ZipWriter } from '../src/backup/zip';
import type { Driver } from '../src/storage/driver';

const clip = (o: Partial<Clip> = {}): Clip => ({ kind: 'text', title: 'n', text: 't', tags: [], source: 'typed', date: '2026-12-01', uses: 0, ...o });
const proj = (n: string) => ({ number: n, title: `House ${n}`, trade: 'construction' as const, status: 'active' as const, site: 'Street 4', currency: 'PKR' });
const put = (...r: Row[]) => ({ puts: r.map((x) => ({ row: x, expect: x.rev - 1 })) });
const dump = async (e: Engine) => { const s = await e.snapshot(); return s.rows.map((r) => canonical(r)).sort(); };
const MIXED = 'دروازہ W-14 — باب 门 “hinge” ‎½″\n\tline';

describe.each(['sqlite', 'idb'] as const)('%s adapter', (ad) => {
  let c = 0; const id = () => `c${c++}`;
  beforeEach(() => { c = 0; });
  async function seeded() {
    const x = await makeEngine(ad); const img = await asset(fx('plain.jpg')), doc = await asset(await pdf());
    const p = row('project', proj('P-1')), p2 = row('project', proj('P-2')), sup = row('party', { name: 'Ali Hardware', roles: ['supplier'], phone: '+923001234567', email: '', address: 'Shop 4' });
    const c1 = row('clip', clip({ kind: 'image', asset: img.digest, mime: img.mime })), c2 = row('clip', clip({ text: MIXED })), trash = row('clip', clip({ title: 'old' }), { deletedAt: '2026-12-02T00:00:00.000Z' });
    const rows: Row[] = [p, p2, sup, c1, c2, trash, row('link', { clipId: c1.id, projectId: p.id }), row('link', { clipId: c1.id, projectId: p2.id }), row('link', { clipId: c2.id, projectId: p.id }),
      row('privateNote', { targetId: sup.id, text: 'SECRET-supplier-note' }), row('privateNote', { targetId: p2.id, projectId: p2.id, text: 'SECRET-p2' }), row('clip', clip({ kind: 'document', asset: doc.digest, mime: doc.mime }))];
    const mat = row('material', { name: 'Hinge', category: 'hinges', grade: '', brand: '', thickness: '', packSize: '', unit: 'pc', color: '', supplierId: sup.id, notes: '' });
    rows.push(mat, row('rate', { materialId: mat.id, supplierId: sup.id, price: 777123, currency: 'PKR', unit: 'pc', pack: '1', packUnit: 'pc', grade: '', brand: '', dimensions: '', tax: 'unknown', transport: 'unknown', date: '2026-12-01', source: '' }));
    rows.push(row('design', { projectId: p.id, clipId: c1.id, name: 'W', description: '', category: '', source: '', dimensions: '', materialId: mat.id, finish: '', shade: '', supplierId: sup.id, currency: 'PKR', selection: 'none', version: 1 }));
    rows.push(row('txn', { projectId: p.id, kind: 'receipt', amount: 60000000, currency: 'PKR', date: '2026-12-01', category: '', method: '', reference: '', note: '' }));
    await x.engine.commit({ ...put(...rows), assets: [img, doc] }, id());
    return { ...x, p, p2, sup, c1, c2, img, doc, rows };
  }

  it('probes with a real write and starts empty', async () => { const { status, engine } = await makeEngine(ad); expect(status).toMatchObject({ state: 'ready', adapter: ad }); expect((await engine.snapshot()).rows.map((r) => r.type)).toEqual(['settings']); });
  it('writes survive a restart', async () => { const x = await seeded(); const before = await dump(x.engine); const e2 = new Engine(x.env); expect((await e2.start()).state).toBe('ready'); expect(await dump(e2)).toEqual(before); expect((await e2.getAsset(x.img.digest))!.bytes).toEqual(x.img.bytes); });
  it('T13 stale save is refused and names the newer version', async () => {
    const { engine } = await makeEngine(ad); const a = row('clip', clip()); await engine.commit(put(a), id());
    const b = edit(a, { title: 'tab 1' }), s = edit(a, { title: 'tab 2' }); await engine.commit(put(b), id());
    await expect(engine.commit(put(s), id())).rejects.toMatchObject({ name: 'ConflictError', current: { d: { title: 'tab 1' } } });
    expect((await engine.snapshot()).rows.find((r) => r.id === a.id)!.d).toMatchObject({ title: 'tab 1' });
  });
  it('a failed batch leaves nothing behind, a repeated one is applied once', async () => {
    const { engine } = await makeEngine(ad); const a = row('clip', clip()), b = row('clip', clip(), { rev: 5 }); const img = await asset(fx('plain.jpg'));
    await expect(engine.commit({ puts: [{ row: a, expect: 0 }, { row: b, expect: 4 }], assets: [img] }, id())).rejects.toThrow('Conflict');
    expect((await engine.snapshot()).rows).toHaveLength(1); expect(await engine.getAsset(img.digest)).toBeNull();
    await engine.commit(put(a), 'same'); const r = await engine.commit(put(a), 'same'); expect(r.changes).toBe(1);
  });
  it('T15/T17 the engine itself refuses video bytes', async () => {
    const { engine } = await makeEngine(ad);
    for (const b of [fx('v.mp4'), fx('v.webm'), motionPhoto()]) await expect(engine.commit({ puts: [], assets: [{ digest: `sha_${await sha256(b)}`, mime: 'image/jpeg', bytes: b }] }, id())).rejects.toThrow('MediaRefused');
    expect((await engine.storage()).assets).toBe(0);
  });
  it('T07 shared attachment survives until its last reference is purged', async () => {
    const x = await seeded(); const l = x.rows.filter((r) => r.type === 'link'); await x.engine.commit({ puts: [], dels: [l[0]!.id] }, id()); expect(await x.engine.getAsset(x.img.digest)).not.toBeNull();
  });
  it('T19 full round trip into the other adapter', async () => {
    const x = await seeded(); const { blob, manifest } = await x.engine.exportFile({ kind: 'full' }); const before = await dump(x.engine); expect(manifest.trash).toBe(1);
    const y = await makeEngine(ad === 'idb' ? 'sqlite' : 'idb'); const pv = await y.engine.inspect(blob); await y.engine.restore(pv.token);
    expect(await dump(y.engine)).toEqual(before); expect(await y.engine.check()).toEqual([]); expect((await y.engine.getAsset(x.doc.digest))!.bytes).toEqual(x.doc.bytes);
    expect((await y.engine.snapshot()).rows.find((r) => r.id === x.c2.id)!.d).toMatchObject({ text: MIXED });
    const e3 = new Engine(y.env); expect(await e3.start()).toMatchObject({ state: 'ready', previous: { reason: 'restore' } }); expect(await dump(e3)).toEqual(before);
    await e3.rollback(); expect((await e3.snapshot()).rows).toHaveLength(1);
  });
  it('T20 project file carries no other project, price or private note', async () => {
    const x = await seeded(); const { blob, manifest } = await x.engine.exportFile({ kind: 'project', projectId: x.p.id });
    const u = unzipSync(new Uint8Array(await blob.arrayBuffer())); const text = Object.entries(u).filter(([n]) => !n.startsWith('assets/')).map(([, b]) => new TextDecoder().decode(b)).join();
    for (const s of ['SECRET', 'P-2', '777123', x.p2.id]) expect(text).not.toContain(s); expect(text).toContain('Ali Hardware'); expect(manifest.assets).toBe(1);
  });
  it('T22 merging the same project twice changes nothing the second time', async () => {
    const x = await seeded(); const { blob } = await x.engine.exportFile({ kind: 'project', projectId: x.p.id }); const y = await makeEngine(ad);
    const a = await y.engine.inspect(blob); await y.engine.merge(a.token, {}, {}); const once = await dump(y.engine);
    const b = await y.engine.inspect(blob); expect(b.plan!.add).toHaveLength(0); expect(b.plan!.conflicts).toHaveLength(0); await y.engine.merge(b.token, {}, {});
    expect(await dump(y.engine)).toEqual(once); expect(once.filter((r) => r.includes('"kind":"receipt"'))).toHaveLength(1);
    const back = await x.engine.inspect(blob); expect(back.plan!.add).toHaveLength(0); expect(back.plan!.conflicts).toHaveLength(0);
    const full = await y.engine.exportFile({ kind: 'full' }); expect((await y.engine.inspect(full.blob)).manifest.scope).toBe('full');
  });
  it('merge keeps divergent edits for a decision and never doubles a receipt', async () => {
    const x = await seeded(); const { blob } = await x.engine.exportFile({ kind: 'full' }); const y = await makeEngine(ad); await y.engine.restore((await y.engine.inspect(blob)).token);
    await y.engine.commit(put(edit(x.c2, { title: 'there' })), id()); await y.engine.commit(put(edit(x.sup, { phone: '+92111' })), id());
    await x.engine.commit(put(edit(x.c2, { title: 'here' })), id());
    const f = await y.engine.exportFile({ kind: 'full' }); const pv = await x.engine.inspect(f.blob);
    expect(pv.plan!.update).toHaveLength(1); expect(pv.plan!.conflicts.map((k) => [k.kind, k.id])).toEqual([['edited', x.c2.id]]);
    await expect(x.engine.merge(pv.token, {}, {})).rejects.toMatchObject({ code: 'unresolved' });
    await x.engine.merge(pv.token, { [x.c2.id]: 'both' }, {}); const rows = (await x.engine.snapshot()).rows;
    expect(rows.filter((r) => r.type === 'clip' && ['here', 'there'].includes((r.d as Clip).title))).toHaveLength(2); expect(rows.filter((r) => r.type === 'txn')).toHaveLength(1); expect(await x.engine.check()).toEqual([]);
    expect((await x.engine.inspect(f.blob)).plan!.conflicts).toHaveLength(0);
  });
  it('merge asks about deletions in both directions', async () => {
    const x = await seeded(); const { blob } = await x.engine.exportFile({ kind: 'full' }); const l = x.rows.find((r) => r.type === 'link' && (r.d as { clipId: string }).clipId === x.c2.id)!;
    await x.engine.commit({ ...put(row('tomb', { of: x.c2.id, ofType: 'clip' }), row('tomb', { of: l.id, ofType: 'link' })), dels: [x.c2.id, l.id] }, id());
    const pv = await x.engine.inspect(blob); expect(pv.plan!.conflicts.map((k) => k.kind)).toEqual(['deletedHere', 'deletedHere']);
    const y = await makeEngine(ad); await y.engine.restore((await y.engine.inspect(blob)).token); const f = await x.engine.exportFile({ kind: 'full' });
    expect((await y.engine.inspect(f.blob)).plan!.conflicts.map((k) => k.kind)).toEqual(['deletedThere', 'deletedThere']);
  });
  it('T21 corruption, cancellation, interruption and lack of space leave the active store intact', async () => {
    const x = await seeded(); const { blob } = await x.engine.exportFile({ kind: 'full' }); const good = new Uint8Array(await blob.arrayBuffer());
    const y = await makeEngine(ad, { estimate: async () => ({ usage: 0, quota: quota }) }); let quota = 1e12; await y.engine.commit(put(row('clip', clip({ title: 'keep me' }))), id()); const before = await dump(y.engine);
    for (const at of [40, Math.floor(good.length / 3), Math.floor(good.length / 2), good.length - 30]) { const bad = good.slice(); bad[at]! ^= 0x55; await expect(y.engine.inspect(new Blob([bad]))).rejects.toThrow(); }
    await expect(y.engine.inspect(new Blob([good.slice(0, good.length / 2)]))).rejects.toMatchObject({ code: 'notBackup' });
    const ac = new AbortController(); ac.abort(); await expect(y.engine.restore((await y.engine.inspect(blob)).token, undefined, ac.signal)).rejects.toMatchObject({ code: 'cancelled' });
    quota = 1000; await expect(y.engine.restore((await y.engine.inspect(blob)).token)).rejects.toMatchObject({ code: 'noSpace' }); quota = 1e12;
    expect(await dump(y.engine)).toEqual(before); expect(await (await y.engine.storage()).previous).toBeNull(); expect((await y.engine.marks()).lastVerified).toBeUndefined();
    // Crash after staging began: next start discards the stage and opens the same store.
    const m = y.marker()!; const orphan = ad === 'idb' ? y.env.idb() : await y.env.sqlite!(); await orphan.open('ds-half', true); await orphan.close(); y.setMarker({ ...m, staging: { adapter: ad, name: 'ds-half' } });
    const e2 = new Engine(y.env); expect((await e2.start()).state).toBe('ready'); expect(await dump(e2)).toEqual(before); expect(y.marker()!.staging).toBeNull();
  });
  it('write failure in the middle of a stage is cleaned up', async () => {
    const x = await seeded(); const { blob } = await x.engine.exportFile({ kind: 'full' }); const y = await makeEnv(ad); let arm = false;
    const wrap = (d: Driver) => { const orig = d.commit.bind(d); d.commit = async (b) => { if (arm && b.assets?.length) throw Object.assign(new Error('disk full'), { name: 'QuotaExceededError' }); return orig(b); }; return d; };
    const i = y.env.idb, s = y.env.sqlite; y.env.idb = () => wrap(i()); if (s) y.env.sqlite = async () => wrap(await s());
    const e = new Engine(y.env); await e.start(); const before = await dump(e); const t = (await e.inspect(blob)).token; arm = true;
    await expect(e.restore(t)).rejects.toMatchObject({ code: 'noSpace' }); arm = false; expect(await dump(e)).toEqual(before); expect((await e.restore(t)).state).toBe('ready');
  });
  it('never opens an empty dataset when the recorded one is missing', async () => {
    const x = await seeded(); const name = x.marker()!.active.name; const d = ad === 'idb' ? x.env.idb() : await x.env.sqlite!(); await x.engine.exportFile({ kind: 'full' }); if (ad === 'idb') { /* release handles */ } await (x.engine as unknown as { closeForTest?: () => void }).closeForTest?.();
    x.setMarker({ active: { adapter: ad, name: 'ds-gone' } }); const e = new Engine(x.env); expect(await e.start()).toMatchObject({ state: 'recover', reason: 'openFailed' });
    x.setMarker(null); const e2 = new Engine(x.env); const s = await e2.start(); expect(s).toMatchObject({ state: 'recover', reason: 'orphans' }); expect((s as { orphans: { name: string }[] }).orphans.map((o) => o.name)).toContain(name);
    expect((await e2.adopt({ adapter: ad, name })).state).toBe('ready'); expect((await e2.snapshot()).rows.length).toBeGreaterThan(5); void d;
  });
  it('schema migration is staged; a failing step keeps the original', async () => {
    const x = await seeded(); const before = await dump(x.engine);
    const bad = new Engine({ ...x.env, schemaVersion: 2, migrations: { 1: () => { throw new Error('boom'); } } }); expect(await bad.start()).toMatchObject({ state: 'recover', detail: 'boom' });
    const same = new Engine(x.env); await same.start(); expect(await dump(same)).toEqual(before);
    const ok = new Engine({ ...x.env, schemaVersion: 2, migrations: { 1: (r) => (r.type === 'clip' ? { ...r, d: { ...r.d, color: 'blue' } as Clip } : r) } }); expect(await ok.start()).toMatchObject({ state: 'ready', migrated: true, previous: { reason: 'migration' } });
    expect((await ok.snapshot()).rows.filter((r) => r.type === 'clip').every((r) => (r.d as Clip).color === 'blue')).toBe(true);
  });
  it('T18 and hostile containers are refused before any write', async () => {
    const { engine } = await makeEngine(ad); const before = await dump(engine); const at = '2026-12-01T00:00:00.000Z';
    const craft = async (as: Uint8Array[], extra?: (z: ZipWriter) => Promise<void>, rows: Row[] = [], opt: { man?: object; drop?: boolean } = {}) => {
      const z = new ZipWriter(); const s = (await engine.snapshot()).rows[0]!; await z.add('records/00001.jsonl', strToU8(rows.map((r) => JSON.stringify(r)).join('\n')), true); await z.add('settings.json', strToU8(JSON.stringify(s)), true);
      for (const a of as) await z.add(`assets/${await sha256(a)}`, a, false); if (extra) await extra(z); const counts: Record<string, number> = { settings: 1 }; for (const r of rows) counts[r.type] = (counts[r.type] ?? 0) + 1;
      const m = { format: 'sitesathi', formatVersion: 1, schemaVersion: 1, scope: 'full', datasetId: 'x', revision: 1, createdAt: at, counts, trash: 0, assets: as.length, assetBytes: 0, external: [], entries: z.entries.map((e) => ({ ...e, mime: 'image/jpeg' })), ...opt.man };
      await z.add('manifest.json', strToU8(JSON.stringify(m)), true); return z.finish('application/zip');
    };
    expect((await engine.inspect(await craft([fx('plain.jpg')]))).manifest.assets).toBe(1);
    await expect(engine.inspect(await craft([fx('v.mp4')]))).rejects.toMatchObject({ code: 'refusedMedia' });
    await expect(engine.inspect(await craft([cat(fx('plain.jpg'), fx('v.mp4'))]))).rejects.toMatchObject({ code: 'refusedMedia' });
    await expect(engine.inspect(await craft([], (z) => z.add('../evil.js', strToU8('x'), false)))).rejects.toMatchObject({ code: 'unsafePath' });
    await expect(engine.inspect(await craft([], (z) => z.add('settings.json', strToU8('{}'), false)))).rejects.toMatchObject({ code: 'duplicateMember' });
    await expect(engine.inspect(await craft([], (z) => z.add('records/00002.jsonl', new Uint8Array(30 * 1024 * 1024), true)))).rejects.toMatchObject({ code: 'expansion' });
    await expect(engine.inspect(await craft([], undefined, [], { man: { schemaVersion: 99 } }))).rejects.toMatchObject({ code: 'newerVersion' });
    const c = row('clip', clip({ asset: `sha_${'a'.repeat(64)}` })); await expect(engine.inspect(await craft([], undefined, [c]))).rejects.toMatchObject({ code: 'relationships' });
    const z1 = row('zone', { projectId: newId('project'), name: 'a', kind: 'room' }); await expect(engine.inspect(await craft([], undefined, [z1]))).rejects.toMatchObject({ code: 'relationships' });
    const p = row('project', proj('9')); const a = row('zone', { projectId: p.id, name: 'a', kind: 'room' }), b = row('zone', { projectId: p.id, name: 'b', kind: 'room', parentId: a.id }); a.d.parentId = b.id; a.h = contentHash(a);
    await expect(engine.inspect(await craft([], undefined, [p, a, b]))).rejects.toMatchObject({ code: 'relationships' });
    await expect(engine.inspect(new Blob([zipSync({ 'a.txt': strToU8('hi') }) as Uint8Array<ArrayBuffer>]))).rejects.toThrow();
    expect(await dump(engine)).toEqual(before);
  });
  it('export and verification dates are separate', async () => {
    const x = await seeded(); const { blob, manifest } = await x.engine.exportFile({ kind: 'full' }); expect((await x.engine.marks()).lastExport).toBeUndefined();
    await x.engine.noteExport(manifest.revision, 'full'); expect((await x.engine.marks()).lastVerified).toBeUndefined(); await x.engine.inspect(blob); expect((await x.engine.marks()).lastVerified).toMatchObject({ revision: manifest.revision });
  });
});
