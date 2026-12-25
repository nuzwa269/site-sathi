import type { DriveLink, Engine, EngineEvent, BootStatus, Marks, Preview, StoreRef, SyncReport, SyncState } from './engine';
import type { AssetInfo, AssetRow, Batch } from './driver';
import { type PackExtra, PackError } from '../sync/pack';
import { ConflictError } from './driver';
import type { Row } from '../core/schema';
import type { Manifest, Scope } from '../backup/file';
import type { Resolution } from '../backup/merge';
import { BackupError } from '../backup/zip';
export interface StorageInfo { adapter: 'sqlite' | 'idb'; assets: number; assetBytes: number; usage: number | null; quota: number | null; previous: { at: string; reason: string } | null }
/** What the interface sees. The implementation is a worker in the app and the engine itself in tests. */
export interface Client {
  start(o?: { ignoreOrphans?: boolean }): Promise<BootStatus>; adopt(r: StoreRef): Promise<BootStatus>; snapshot(): Promise<{ rows: Row[]; marks: Marks; datasetId: string }>; marks(): Promise<Marks>;
  commit(b: Batch, cid: string): Promise<{ changes: number }>; getAsset(d: string): Promise<AssetRow | null>; storage(): Promise<StorageInfo>;
  exportFile(s: Scope, op: string): Promise<{ blob: Blob; manifest: Manifest }>; noteExport(rev: number, scope: string): Promise<Marks>; inspect(f: Blob, op: string): Promise<Preview>;
  restore(token: string, op: string): Promise<BootStatus>; rollback(): Promise<BootStatus>; discardPrevious(): Promise<boolean>; merge(t: string, c: Record<string, Resolution>, n: Record<string, string>): Promise<{ added: number; updated: number; same: number }>;
  check(): Promise<string[]>; salvage(r: StoreRef): Promise<{ blob: Blob }>; activeRef(): Promise<StoreRef | null>;
  syncState(): Promise<SyncState>; syncNote(p: Partial<DriveLink>): Promise<DriveLink>; syncPack(x: PackExtra): Promise<{ bytes: Uint8Array; seq: number; dev: string; records: number }>; syncMerge(b: Uint8Array, join?: boolean): Promise<SyncReport>; syncAssets(): Promise<{ have: AssetInfo[]; missing: string[] }>;
  cancel(op: string): void; takeOver(): void; subscribe(f: (e: EngineEvent) => void): () => void;
}
const revive = (v: { name: string; message: string; code?: string; detail?: string; id?: string; current?: Row | null }): Error => {
  if (v.name === 'ConflictError') return new ConflictError(v.id!, v.current ?? null);
  if (v.name === 'BackupError') return new BackupError(v.code!, v.detail);
  if (v.name === 'PackError') return new PackError(v.code as 'damaged');
  return Object.assign(new Error(v.message), { name: v.name });
};
function build(call: (m: string, a: unknown[]) => Promise<unknown>, extra: Pick<Client, 'cancel' | 'takeOver' | 'subscribe'>): Client {
  return new Proxy(extra as Client, { get: (t, k: string) => (k in t ? (t as never)[k] : k === 'then' ? undefined : (...a: unknown[]) => call(k, a)) });
}
export function workerClient(w: Worker, onFatal: (e: string) => void): Client {
  const wait = new Map<number, { ok: (v: unknown) => void; no: (e: unknown) => void }>(), subs = new Set<(e: EngineEvent) => void>(); let n = 0;
  w.onmessage = (ev) => { const d = ev.data; if (d.t === 'event') { for (const s of subs) s(d.e); return; } const p = wait.get(d.id); if (!p) return; wait.delete(d.id); if (d.ok) p.ok(d.v); else p.no(revive(d.v)); };
  w.onerror = (e) => { onFatal(e.message || 'Worker failed'); for (const p of wait.values()) p.no(new Error('StorageWorkerFailed')); wait.clear(); };
  return build((m, a) => new Promise((ok, no) => { const id = n++; wait.set(id, { ok, no }); w.postMessage({ id, m, a }); }), {
    cancel: (op) => w.postMessage({ id: -1, m: 'cancel', a: [op] }), takeOver: () => w.postMessage({ id: -1, m: 'takeOver', a: [] }), subscribe: (f) => { subs.add(f); return () => { subs.delete(f); }; },
  });
}
/** Same contract without a worker. Arguments and results are cloned, as the worker boundary would. */
export function directClient(engine: Engine): Client {
  const subs = new Set<(e: EngineEvent) => void>(); engine.onEvent = (e) => { for (const s of subs) s(structuredClone(e)); };
  const clone = (v: unknown): unknown => (v instanceof Blob || (v && typeof v === 'object' && Object.values(v).some((x) => x instanceof Blob)) ? v : structuredClone(v));
  return build(async (m, a) => { if (m === 'exportFile' || m === 'inspect' || m === 'restore') a = [a[0]]; return clone(await (engine as unknown as Record<string, (...x: unknown[]) => Promise<unknown>>)[m]!(...a.map(clone))); }, { cancel: () => {}, takeOver: () => {}, subscribe: (f) => { subs.add(f); return () => { subs.delete(f); }; } });
}
