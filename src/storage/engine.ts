import type { Row, Tomb, Vec } from '../core/schema';
import { DEFAULT_SETTINGS, refsOf, SCHEMA_VERSION, SETTINGS_ID, contentHash } from '../core/schema';
import { isAssetRef } from '../core/id';
import { sha256 } from '../core/hash';
import { assertStorable } from '../media/admit';
import type { AssetInfo, AssetRow, Batch, Driver } from './driver';
import { migrateRows, type Migration, MIGRATIONS } from './migrate';
import { type Manifest, openBackup, type OpenedBackup, type Progress, type Scope, writeBackup } from '../backup/file';
import { mergeBatch, type MergePlan, planMerge, type Resolution } from '../backup/merge';
import { validateRows } from '../backup/validate';
import { assetsOf } from '../backup/scope';
import { BackupError } from '../backup/zip';
import { covers, joinVec, mergeDevices } from '../sync/merge';
import { PACK_FORMAT, type PackExtra, readPack, writePack } from '../sync/pack';

/** What this device remembers about its copy in Drive. It lives in the data store, so it is replaced together with the records it speaks of. */
export interface DriveLink {
  /** the person connected Drive on this device */ on: boolean; /** the first joining is finished */ joined: boolean;
  account?: string; email?: string; folder?: string; /** this device's own file */ file?: string; fileMark?: string;
  /** the last change of this device that is in Drive */ pushed: number; /** other devices' files already taken in: file id to its mark */ seen: Record<string, string>;
  /** photos and files in Drive: digest to file id */ blobs: Record<string, string>; listedAt?: string; savedAt?: string; licence?: string; /** earlier names of this same device, after a restore */ olds: string[];
}
export const NO_DRIVE: DriveLink = { on: false, joined: false, pushed: 0, seen: {}, blobs: {}, olds: [] };
export interface SyncState { dev: string; seq: number; know: Vec; drive: DriveLink; /** anything the person entered; folders and settings do not count */ content: number }
export interface SyncReport { dev: string; added: number; updated: number; removed: number; clashes: number; extra: PackExtra; problems: string[] }

export interface StoreRef { adapter: 'sqlite' | 'idb'; name: string }
export interface BootMarker { active: StoreRef; previous?: (StoreRef & { at: string; reason: 'restore' | 'migration' }) | null; staging?: StoreRef | null }
/** Small durable pointer to the active store. Replacing it is the atomic switch. */
export interface BootStore { get(): Promise<BootMarker | null>; set(m: BootMarker): Promise<void> }
export interface EngineEnv {
  idb: () => Driver; sqlite: (() => Promise<Driver>) | null; boot: BootStore;
  estimate?: () => Promise<{ usage: number; quota: number } | null>; now?: () => Date; prefer?: 'sqlite' | 'idb';
  schemaVersion?: number; migrations?: Record<number, Migration>;
}
export interface Probe { sqlite: 'ok' | 'unavailable' | 'failed'; idb: 'ok' | 'failed'; note: string }
export type BootStatus =
  | { state: 'ready'; adapter: 'sqlite' | 'idb'; probe: Probe | null; previous: BootMarker['previous']; datasetId: string; migrated?: boolean }
  | { state: 'recover'; reason: 'openFailed' | 'orphans' | 'noStorage'; adapter?: 'sqlite' | 'idb'; detail: string; orphans: StoreRef[]; previous: BootMarker['previous'] };
export interface Marks { changes: number; lastExport?: { at: string; changes: number; scope: string }; lastVerified?: { at: string; revision: number; fileCreatedAt: string } }
export interface Preview { token: string; manifest: Manifest; sameDataset: boolean; plan: MergePlan | null }
const newDev = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('');
const rand = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');

async function probeDriver(d: Driver): Promise<void> {
  // A real write, reopen, read and cleanup. Feature detection alone is not trusted.
  const n = `probe-${rand()}`, bytes = crypto.getRandomValues(new Uint8Array(5000));
  try {
    await d.open(n, true);
    await d.commit({ puts: [], assets: [{ digest: 'probe', mime: 'x', bytes }], meta: { t: 1 } });
    await d.close(); await d.open(n, false);
    const back = await d.getAsset('probe');
    if (!back || back.bytes.length !== 5000 || back.bytes.some((x, i) => x !== bytes[i])) throw new Error('Probe mismatch');
  } finally { try { await d.close(); await d.destroy(n); } catch { /* cleanup is retried at next start */ } }
}

interface Ident { dev: string; seq: number; know: Vec }
/** Marks a record as changed here. A permanent deletion also carries everything this device had seen, which is what it may delete elsewhere. */
const stamp = (r: Row, id: Ident): Row => ({ ...r, v: { ...(r.type === 'tomb' ? joinVec(r.v, id.know) : r.v), [id.dev]: id.seq } });
export class Engine {
  #d: Driver | null = null; #marker: BootMarker | null = null; #opened = new Map<string, { b: OpenedBackup; plan: MergePlan | null }>(); #sqlite: Driver | null = null; #tail: Promise<unknown> = Promise.resolve();
  onEvent: (e: EngineEvent) => void = () => {};
  constructor(private env: EngineEnv) {}
  private get d() { if (!this.#d) throw new Error('NotReady'); return this.#d; }
  private now() { return this.env.now?.() ?? new Date(); }
  private get schema() { return this.env.schemaVersion ?? SCHEMA_VERSION; }
  /** All mutating work runs one at a time. */
  #serial<T>(fn: () => Promise<T>): Promise<T> { const p = this.#tail.then(fn, fn); this.#tail = p.catch(() => {}); return p; }
  async #driver(a: 'sqlite' | 'idb'): Promise<Driver> {
    if (a === 'idb') return this.env.idb();
    if (!this.env.sqlite) throw new Error('SQLite storage is unavailable in this browser');
    return (this.#sqlite ??= await this.env.sqlite());
  }

  async start(opt: { ignoreOrphans?: boolean } = {}): Promise<BootStatus> {
    let marker: BootMarker | null;
    try { marker = await this.env.boot.get(); } catch (e) { return { state: 'recover', reason: 'noStorage', detail: String(e), orphans: [], previous: null }; }
    if (marker) {
      this.#marker = marker;
      if (marker.staging) { try { const s = await this.#driver(marker.staging.adapter); if (await s.exists(marker.staging.name)) await s.destroy(marker.staging.name); await this.#mark({ staging: null }); } catch { /* unfinished stage is unused; try again next time */ } }
      try {
        const d = await this.#driver(marker.active.adapter);
        await d.open(marker.active.name, false); this.#d = d;
        const migrated = await this.#migrateIfNeeded();
        return { state: 'ready', adapter: marker.active.adapter, probe: null, previous: this.#marker!.previous ?? null, datasetId: (await this.d.getMeta<string>('datasetId'))!, ...(migrated ? { migrated } : {}) };
      } catch (e) { // Never start an empty dataset in place of one that failed to open.
        this.#d = null;
        return { state: 'recover', reason: 'openFailed', adapter: marker.active.adapter, detail: e instanceof Error ? e.message : String(e), orphans: [], previous: marker.previous ?? null };
      }
    }
    const probe: Probe = { sqlite: 'unavailable', idb: 'ok', note: '' };
    let pick: 'sqlite' | 'idb' | null = null;
    if (this.env.sqlite && this.env.prefer !== 'idb') { try { await probeDriver(await this.#driver('sqlite')); probe.sqlite = 'ok'; pick = 'sqlite'; } catch (e) { probe.sqlite = 'failed'; probe.note = e instanceof Error ? e.message : String(e); this.#sqlite = null; } }
    if (!pick) { try { await probeDriver(await this.#driver('idb')); pick = 'idb'; } catch (e) { probe.idb = 'failed'; return { state: 'recover', reason: 'noStorage', detail: `${probe.note} ${e instanceof Error ? e.message : String(e)}`.trim(), orphans: [], previous: null }; } }
    const orphans: StoreRef[] = [];
    for (const a of ['sqlite', 'idb'] as const) { try { if (a === 'sqlite' && probe.sqlite !== 'ok') continue; for (const n of await (await this.#driver(a)).list()) if (n.startsWith('ds-')) orphans.push({ adapter: a, name: n }); } catch { /* listed only when reachable */ } }
    if (orphans.length && !opt.ignoreOrphans) return { state: 'recover', reason: 'orphans', detail: '', orphans, previous: null };
    const ref: StoreRef = { adapter: pick, name: `ds-${rand()}` };
    const d = await this.#driver(pick);
    await d.open(ref.name, true);
    const at = this.now().toISOString(), datasetId = crypto.randomUUID();
    const row: Row<'settings'> = { id: SETTINGS_ID, type: 'settings', rev: 1, createdAt: at, updatedAt: at, deletedAt: null, h: '', lin: [], d: structuredClone(DEFAULT_SETTINGS) }; row.h = contentHash(row);
    const dev = newDev(); row.v = { [dev]: 1 };
    await d.commit({ puts: [{ row, expect: 0 }], meta: { datasetId, schema: this.schema, changes: 0, recent: [], dev, seq: 1, know: { [dev]: 1 } } });
    this.#d = d; this.#marker = { active: ref, previous: null }; await this.env.boot.set(this.#marker);
    return { state: 'ready', adapter: pick, probe, previous: null, datasetId };
  }
  async #mark(p: Partial<BootMarker>) { const m = { ...this.#marker!, ...p }; await this.env.boot.set(m); this.#marker = m; }
  /** Recovery: open an existing store the marker does not know about, or go back to the preserved copy. */
  async adopt(ref: StoreRef): Promise<BootStatus> {
    const d = await this.#fresh(ref.adapter);
    await d.open(ref.name, false);
    const real = await d.getMeta('datasetId');
    await d.close();
    if (!real) throw new Error('StoreMissing');
    await this.#d?.close(); this.#sqlite = null;
    const prev = this.#marker?.active && this.#marker.active.name !== ref.name ? { ...this.#marker.active, at: this.now().toISOString(), reason: 'restore' as const } : null;
    await this.env.boot.set({ active: { adapter: ref.adapter, name: ref.name }, previous: prev }); this.#marker = null; this.#d = null;
    const s = await this.start();
    // An older copy must not quietly take part in the exchange with Drive: the person decides that again.
    if (s.state === 'ready') { const l = await this.#drive(); if (l.joined) await this.#d!.commit({ puts: [], meta: { drive: { ...l, joined: false, seen: {} } } }); }
    return s;
  }
  async #migrateIfNeeded(): Promise<boolean> {
    const v = (await this.d.getMeta<number>('schema')) ?? 1;
    if (v === this.schema) return false;
    if (v > this.schema) throw new Error('NewerSchema');
    const rows = migrateRows(await this.d.loadAll(), v, this.schema, this.env.migrations ?? MIGRATIONS);
    const old = this.d;
    await this.#stageAndSwitch(rows, (await old.listAssets()).map((a) => ({ digest: a.digest, size: a.size })), async (x) => (await old.getAsset(x))!, { datasetId: await old.getMeta('datasetId'), changes: (await old.getMeta('changes')) ?? 0, lastExport: await old.getMeta('lastExport'), lastVerified: await old.getMeta('lastVerified'), external: await old.getMeta('external') }, 'migration');
    return true;
  }

  async snapshot(): Promise<{ rows: Row[]; marks: Marks; datasetId: string }> { return { rows: await this.d.loadAll(), marks: await this.marks(), datasetId: (await this.d.getMeta<string>('datasetId'))! }; }
  async marks(): Promise<Marks> { return { changes: (await this.d.getMeta<number>('changes')) ?? 0, lastExport: await this.d.getMeta('lastExport'), lastVerified: await this.d.getMeta('lastVerified') }; }
  /** The only write path for records and attachments. Every attachment is inspected again right here. */
  commit(b: Batch, cid: string): Promise<{ changes: number }> {
    return this.#serial(async () => {
      const recent = (await this.d.getMeta<string[]>('recent')) ?? [];
      const id = await this.#ident(); let changes = (await this.d.getMeta<number>('changes')) ?? 0;
      if (recent.includes(cid)) return { changes };
      for (const a of b.assets ?? []) {
        const s = assertStorable(a.bytes);
        if (s.mime !== a.mime || a.digest !== `sha_${await sha256(a.bytes)}`) throw new Error('MediaRefused:corrupt');
      }
      await this.#room((b.assets ?? []).reduce((n, a) => n + a.bytes.length, 0));
      const own = !!(b.puts.length || b.dels?.length); if (own) { changes++; id.seq++; id.know[id.dev] = id.seq; b = { ...b, puts: b.puts.map((p) => ({ ...p, row: stamp(p.row, id) })) }; }
      await this.d.commit({ ...b, meta: { ...b.meta, changes, recent: [...recent, cid].slice(-40), ...(own ? { seq: id.seq, know: id.know } : {}) } });
      if (b.dels?.length) await this.#sweep();
      this.onEvent({ t: 'changed', rows: b.puts.map((p) => p.row), dels: b.dels ?? [], changes, cid });
      return { changes };
    });
  }
  async #room(need: number) {
    if (!need) return;
    const e = await this.env.estimate?.().catch(() => null);
    if (e && e.quota > 0 && e.quota - e.usage < need * 1.15 + 1024 * 1024) throw new BackupError('noSpace', String(need));
  }
  /** Attachment bytes go only when no record, revision or trash entry refers to them any more. */
  async #sweep() {
    const used = assetsOf(await this.d.loadAll());
    const dead = (await this.d.listAssets()).filter((a) => !used.has(a.digest)).map((a) => a.digest);
    if (dead.length) await this.d.commit({ puts: [], assetDels: dead });
  }
  async getAsset(digest: string): Promise<AssetRow | null> { return isAssetRef(digest) ? this.d.getAsset(digest) : null; }
  async storage() {
    const a = await this.d.listAssets(), e = await this.env.estimate?.().catch(() => null);
    return { adapter: this.d.kind, assets: a.length, assetBytes: a.reduce((n, x) => n + x.size, 0), usage: e?.usage ?? null, quota: e?.quota ?? null, previous: this.#marker?.previous ?? null };
  }
  async exportFile(scope: Scope, progress?: Progress, signal?: AbortSignal) {
    const rows = await this.d.loadAll();
    const list = new Map((await this.d.listAssets()).map((a) => [a.digest, a.size]));
    const need = [...assetsOf(rows)].reduce((n, d) => n + (list.get(d) ?? 0), 0);
    if (scope.kind === 'full') await this.#room(need);
    const revision = (await this.d.getMeta<number>('changes')) ?? 0;
    const r = await writeBackup({ rows, getAsset: (d) => this.d.getAsset(d), datasetId: (await this.d.getMeta<string>('datasetId'))!, revision, external: (await this.d.getMeta<string[]>('external')) ?? [] }, scope, { now: this.now(), progress, signal });
    return r;
  }
  /** Recorded only after the browser accepted the finished file. This is an export date, never a verified date. */
  async noteExport(revision: number, scope: string) { return this.#serial(async () => { await this.d.commit({ puts: [], meta: { lastExport: { at: this.now().toISOString(), changes: revision, scope } } }); return this.marks(); }); }
  async inspect(file: Blob, progress?: Progress, signal?: AbortSignal): Promise<Preview> {
    const b = await openBackup(file, { progress, signal });
    const ready = !!this.#d;
    const plan = ready ? planMerge(await this.d.loadAll(), b.rows) : null;
    const sameDataset = ready && b.manifest.datasetId === (await this.d.getMeta('datasetId'));
    const token = rand(); this.#opened.clear(); this.#opened.set(token, { b, plan });
    if (sameDataset && b.manifest.scope === 'full') await this.#serial(() => this.d.commit({ puts: [], meta: { lastVerified: { at: this.now().toISOString(), revision: b.manifest.revision, fileCreatedAt: b.manifest.createdAt } } }));
    return { token, manifest: { ...b.manifest, entries: [] }, sameDataset, plan };
  }
  #take(token: string) { const o = this.#opened.get(token); if (!o) throw new BackupError('expired'); return o; }
  /** Replace the active dataset. The current one stays active until the staged copy has been fully checked. */
  async restore(token: string, progress?: Progress, signal?: AbortSignal): Promise<BootStatus> {
    return this.#serial(async () => {
      const { b } = this.#take(token);
      if (b.manifest.scope !== 'full') throw new BackupError('notFull');
      if (!this.#marker) { const s = await this.start({ ignoreOrphans: true }); if (s.state !== 'ready') throw new Error('NoStorage'); }
      await this.#stageAndSwitch(b.rows, b.assets.map((a) => ({ digest: a.digest, size: a.bytes })), async (d) => { const x = b.assets.find((a) => a.digest === d)!; return { digest: d, mime: x.mime, bytes: await b.readAsset(d) }; },
        { datasetId: b.manifest.datasetId, changes: b.manifest.revision, external: b.manifest.external, lastVerified: { at: this.now().toISOString(), revision: b.manifest.revision, fileCreatedAt: b.manifest.createdAt } }, 'restore', progress, signal);
      this.#opened.delete(token);
      this.onEvent({ t: 'reset' });
      return { state: 'ready' as const, adapter: this.#marker!.active.adapter, probe: null, previous: this.#marker!.previous ?? null, datasetId: b.manifest.datasetId };
    });
  }
  async #ident(d: Driver = this.d): Promise<Ident> {
    const dev = await d.getMeta<string>('dev'); if (dev) return { dev, seq: (await d.getMeta<number>('seq')) ?? 1, know: { ...(await d.getMeta<Vec>('know')) } };
    const n = newDev(); await d.commit({ puts: [], meta: { dev: n, seq: 1, know: { [n]: 1 } } }); return { dev: n, seq: 1, know: { [n]: 1 } };
  }
  async #drive(): Promise<DriveLink> { return { ...NO_DRIVE, ...(await this.d.getMeta<DriveLink>('drive')) }; }
  /* ---------- the exchange with Drive ---------- */
  async syncState(): Promise<SyncState> { const rows = await this.d.loadAll(); return { ...(await this.#ident()), drive: await this.#drive(), content: rows.filter((r) => !['settings', 'folder', 'tomb', 'history', 'clash'].includes(r.type)).length }; }
  syncNote(p: Partial<DriveLink>): Promise<DriveLink> { return this.#serial(async () => { const n = { ...(await this.#drive()), ...p }; await this.d.commit({ puts: [], meta: { drive: n } }); return n; }); }
  /** Everything this device holds, as one file. `seq` is the last change it contains. */
  syncPack(extra: PackExtra): Promise<{ bytes: Uint8Array; seq: number; dev: string; records: number }> {
    return this.#serial(async () => {
      const id = await this.#ident(), rows = await this.d.loadAll(); rows.sort((a, b) => (a.id < b.id ? -1 : 1));
      return { bytes: await writePack({ app: 'sitesathi', format: PACK_FORMAT, schema: this.schema, dev: id.dev, seq: id.seq, know: id.know, at: this.now().toISOString(), extra, rows: rows.map((r) => (r.v ? r : { ...r, v: { [id.dev]: 1 } })) }), seq: id.seq, dev: id.dev, records: rows.length };
    });
  }
  /** Takes in another device's file in one atomic step. A damaged file changes nothing. */
  async syncMerge(bytes: Uint8Array, join = false): Promise<SyncReport> {
    const p = await readPack(bytes, this.schema);
    return this.#serial(async () => {
      const id = await this.#ident(), local = await this.d.loadAll(), base: SyncReport = { dev: p.dev, added: 0, updated: 0, removed: 0, clashes: 0, extra: p.extra, problems: [] };
      if (p.dev === id.dev || (!join && covers(id.know, { [p.dev]: p.seq }))) return base;
      const m = mergeDevices({ local, incoming: p.rows, join });
      const know = joinVec(id.know, p.know); id.know = know; if (m.puts.some((x) => x.mine)) { id.seq++; know[id.dev] = id.seq; }
      const puts = m.puts.map((x) => ({ row: x.mine ? { ...x.row, v: { ...x.row.v, [id.dev]: id.seq } } : x.row, expect: x.expect }));
      const after = new Map(local.map((r) => [r.id, r])); for (const x of puts) after.set(x.row.id, x.row); for (const d of m.dels) after.delete(d);
      const rows = [...after.values()], external = new Set((await this.d.getMeta<string[]>('external')) ?? []), problems = validateRows(rows, assetsOf(rows), external);
      const changes = ((await this.d.getMeta<number>('changes')) ?? 0) + (m.added + m.updated + m.dels.length ? 1 : 0);
      await this.d.commit({ puts, dels: m.dels, meta: { know, seq: id.seq, changes } });
      if (m.dels.length) await this.#sweep();
      this.onEvent({ t: 'changed', rows: puts.map((x) => x.row), dels: m.dels, changes, cid: 'sync' });
      return { ...base, added: m.added, updated: m.updated, removed: m.removed, clashes: m.clashes, problems };
    });
  }
  /** Photos and files the records speak of: the ones here, and the ones still to be fetched. */
  async syncAssets(): Promise<{ have: AssetInfo[]; missing: string[] }> { const used = assetsOf(await this.d.loadAll()), have = (await this.d.listAssets()).filter((a) => used.has(a.digest)), h = new Set(have.map((a) => a.digest)); return { have, missing: [...used].filter((d) => !h.has(d)) }; }
  async #stageAndSwitch(rows: Row[], assets: { digest: string; size: number }[], read: (d: string) => Promise<AssetRow>, meta: Record<string, unknown>, reason: 'restore' | 'migration', progress?: Progress, signal?: AbortSignal) {
    const active = this.#marker!.active;
    // A new store is a new device for the exchange with Drive, so that its counts never repeat those of the store before it.
    const dev = newDev(), was = this.#d ? await this.#drive() : NO_DRIVE, before = this.#d ? (await this.#ident()).dev : null;
    const drive: DriveLink = { ...was, joined: was.joined && reason === 'migration', pushed: 0, seen: {}, file: undefined, fileMark: undefined, olds: before && was.on ? [...was.olds, before] : was.olds };
    rows = rows.map((r) => (r.v ? r : { ...r, v: { [dev]: 1 } })); meta = { ...meta, dev, seq: 1, know: { ...(reason === 'migration' && this.#d ? (await this.#ident()).know : {}), [dev]: 1 }, drive: JSON.parse(JSON.stringify(drive)) as DriveLink };
    await this.#room(assets.reduce((n, a) => n + a.size, 0));
    const ref: StoreRef = { adapter: active.adapter, name: `ds-${rand()}` };
    await this.#mark({ staging: ref });
    const stage = await this.#fresh(ref.adapter); // one driver object per open store
    try {
      await stage.open(ref.name, true);
      for (let i = 0; i < rows.length; i += 1000) { if (signal?.aborted) throw new BackupError('cancelled'); await stage.commit({ puts: rows.slice(i, i + 1000).map((row) => ({ row, expect: 0 })) }); }
      let n = 0;
      for (const a of assets) { if (signal?.aborted) throw new BackupError('cancelled'); const x = await read(a.digest); assertStorable(x.bytes); await stage.commit({ puts: [], assets: [x] }); progress?.(++n, assets.length); }
      await stage.commit({ puts: [], meta: { ...Object.fromEntries(Object.entries(meta).filter(([, v]) => v !== undefined)), schema: this.schema, recent: [] } });
      const back = await stage.loadAll(), have = await stage.listAssets();
      if (back.length !== rows.length || have.length !== new Set(assets.map((a) => a.digest)).size) throw new BackupError('counts');
      const full = new Set(have.map((a) => a.digest)); for (const a of have) if (a.size !== assets.find((x) => x.digest === a.digest)!.size) throw new BackupError('counts');
      const bad = validateRows(back, full, new Set((meta.external as string[] | undefined) ?? [])); if (bad.length) throw new BackupError('relationships', bad[0]);
      if (signal?.aborted) throw new BackupError('cancelled');
    } catch (e) {
      try { await stage.close(); await stage.destroy(ref.name); await this.#mark({ staging: null }); } catch { /* removed at next start */ }
      if (e instanceof Error && /quota|full/i.test(`${e.name} ${e.message}`)) throw new BackupError('noSpace');
      throw e;
    }
    const oldPrev = this.#marker!.previous;
    await this.#mark({ active: ref, previous: { ...active, at: this.now().toISOString(), reason }, staging: null }); // the switch
    const old = this.#d; this.#d = stage;
    if (ref.adapter === 'sqlite') this.#sqlite = stage;
    try { await old?.close(); if (oldPrev) await stage.destroy(oldPrev.name); } catch { /* an unused copy may remain; it is harmless */ }
  }
  async #fresh(a: 'sqlite' | 'idb'): Promise<Driver> { return a === 'idb' ? this.env.idb() : this.env.sqlite!(); }
  /** Go back to the copy kept before the last replacement. The two copies trade places, so this can itself be undone. */
  async rollback(): Promise<BootStatus> {
    return this.#serial(async () => {
      const p = this.#marker?.previous; if (!p) throw new Error('NoPreviousCopy');
      const r = await this.adopt({ adapter: p.adapter, name: p.name }); this.onEvent({ t: 'reset' }); return r;
    });
  }
  async discardPrevious() { return this.#serial(async () => { const p = this.#marker?.previous; if (p) { await this.#mark({ previous: null }); await (await this.#fresh(p.adapter)).destroy(p.name); } return true; }); }
  async merge(token: string, choice: Record<string, Resolution>, renumber: Record<string, string>): Promise<{ added: number; updated: number; same: number }> {
    return this.#serial(async () => {
      const o = this.#take(token), current = await this.d.loadAll();
      const plan = planMerge(current, o.b.rows);
      if (plan.conflicts.some((c) => !choice[c.id])) { o.plan = plan; throw new BackupError('unresolved'); }
      const batch = mergeBatch(plan, choice, renumber, this.now().toISOString());
      const after = new Map(current.map((r) => [r.id, r])); for (const p of batch.puts) after.set(p.row.id, p.row); for (const d of batch.dels ?? []) after.delete(d);
      const have = new Set((await this.d.listAssets()).map((a) => a.digest));
      const needed = [...assetsOf(batch.puts.map((p) => p.row))].filter((d) => !have.has(d));
      const problems = validateRows([...after.values()], new Set([...have, ...needed]), new Set([...o.b.manifest.external, ...((await this.d.getMeta<string[]>('external')) ?? [])]));
      if (problems.length) throw new BackupError('relationships', problems[0]);
      await this.#room(needed.reduce((n, d) => n + (o.b.assets.find((a) => a.digest === d)?.bytes ?? 0), 0));
      const assets: AssetRow[] = [];
      for (const d of needed) { const bytes = await o.b.readAsset(d); assets.push({ digest: d, mime: assertStorable(bytes).mime, bytes }); }
      const changes = ((await this.d.getMeta<number>('changes')) ?? 0) + (batch.puts.length ? 1 : 0);
      const ids = new Set(after.keys());
      const external = [...new Set([...((await this.d.getMeta<string[]>('external')) ?? []), ...o.b.manifest.external])].filter((x) => !ids.has(x));
      const id = await this.#ident(); id.seq++; id.know[id.dev] = id.seq; const vs = new Map(current.map((r) => [r.id, r.v]));
      await this.d.commit({ puts: batch.puts.map((p) => ({ ...p, row: stamp({ ...p.row, v: joinVec(p.row.v, vs.get(p.row.type === 'tomb' ? (p.row.d as Tomb).of : p.row.id)) }, id) })), dels: batch.dels, assets, meta: { changes, external, seq: id.seq, know: id.know } });
      this.#opened.delete(token);
      this.onEvent({ t: 'reset' });
      return { added: plan.add.length, updated: plan.update.length, same: plan.same };
    });
  }
  async check(): Promise<string[]> { const rows = await this.d.loadAll(); return validateRows(rows, new Set((await this.d.listAssets()).map((a) => a.digest)), new Set((await this.d.getMeta<string[]>('external')) ?? [])); }
  /** Emergency copy of whatever can still be read, when the normal start failed. */
  async salvage(ref: StoreRef) { const d = await this.#fresh(ref.adapter); await d.open(ref.name, false); try { return await writeBackup({ rows: await d.loadAll(), getAsset: (x) => d.getAsset(x), datasetId: (await d.getMeta<string>('datasetId')) ?? 'unknown', revision: (await d.getMeta<number>('changes')) ?? 0, external: (await d.getMeta<string[]>('external')) ?? [] }, { kind: 'full' }, { now: this.now() }); } finally { await d.close(); } }
  async activeRef() { return this.#marker?.active ?? null; }
  /** Record ids that hold a given attachment, used by tests and the storage page. */
  async holders(digest: string) { return (await this.d.loadAll()).filter((r) => refsOf(r.d).has(digest)).map((r) => r.id); }
}
export type EngineEvent = { t: 'changed'; rows: Row[]; dels: string[]; changes: number; cid: string } | { t: 'reset' } | { t: 'progress'; op: string; done: number; total: number };
