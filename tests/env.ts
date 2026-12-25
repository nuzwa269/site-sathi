import sqlite3Init, { type Database, type Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import { IDBFactory } from 'fake-indexeddb';
import { Engine, type BootMarker, type EngineEnv } from '../src/storage/engine';
import { IdbDriver } from '../src/storage/idbDriver';
import { SqliteDriver, type SqliteFiles } from '../src/storage/sqliteDriver';
import type { Row } from '../src/core/schema';
import { contentHash, type DataMap } from '../src/core/schema';
import { newId, type RecType } from '../src/core/id';
import { inspect } from '../src/media/scan';
import { sha256 } from '../src/core/hash';

let sq: Promise<Sqlite3Static> | null = null;
/** Real SQLite WASM. Files are in-memory databases that survive close, standing in for the OPFS pool. */
export class MemFiles implements SqliteFiles {
  map = new Map<string, Database>();
  constructor(private s: Sqlite3Static) {}
  open(n: string) {
    if (!this.map.has(n)) this.map.set(n, new this.s.oo1.DB(':memory:'));
    const db = this.map.get(n)!;
    return new Proxy(db, { get: (t, k) => (k === 'close' ? () => {} : typeof (t as never)[k] === 'function' ? ((t as never)[k] as (...a: unknown[]) => unknown).bind(t) : (t as never)[k]) });
  }
  names() { return [...this.map.keys()]; }
  unlink(n: string) { this.map.get(n)?.close(); this.map.delete(n); }
}
export async function makeEnv(adapter: 'sqlite' | 'idb', over: Partial<EngineEnv> = {}) {
  indexedDB = new IDBFactory();
  const files = new MemFiles(await (sq ??= sqlite3Init()));
  let marker: BootMarker | null = null;
  const env: EngineEnv = { idb: () => new IdbDriver(), sqlite: async () => new SqliteDriver(files), prefer: adapter, boot: { get: async () => structuredClone(marker), set: async (m) => { marker = structuredClone(m); } }, ...over };
  if (adapter === 'idb') env.sqlite = null;
  return { env, files, marker: () => marker, setMarker: (m: BootMarker | null) => { marker = m; } };
}
export async function makeEngine(adapter: 'sqlite' | 'idb', over: Partial<EngineEnv> = {}) { const e = await makeEnv(adapter, over); const engine = new Engine(e.env); const status = await engine.start(); return { ...e, engine, status }; }
export function row<T extends RecType>(type: T, d: DataMap[T], over: Partial<Row<T>> = {}): Row<T> { const t = '2026-12-01T00:00:00.000Z'; const r = { id: newId(type), type, rev: 1, createdAt: t, updatedAt: t, deletedAt: null, h: '', lin: [], d, ...over } as Row<T>; r.h = contentHash(r); return r; }
export function edit<T extends RecType>(r: Row<T>, d: Partial<DataMap[T]>): Row<T> { const n = { ...r, rev: r.rev + 1, d: { ...r.d, ...d }, lin: [...r.lin, r.h] } as Row<T>; n.h = contentHash(n); return n; }
export async function asset(bytes: Uint8Array) { const r = inspect(bytes); return { digest: `sha_${await sha256(bytes)}`, mime: r.ok ? r.mime : 'x', bytes }; }
