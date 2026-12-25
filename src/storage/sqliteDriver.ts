import type { Database, SAHPoolUtil, Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import type { Row } from '../core/schema';
import { type AssetInfo, type Batch, ConflictError, type Driver } from './driver';
/** Where database files live. Production uses the OPFS access-handle pool; tests inject an in-memory file map. */
export interface SqliteFiles { open(name: string): Database; names(): string[]; unlink(name: string): void; reserve?(n: number): Promise<void> }
export function opfsFiles(pool: SAHPoolUtil): SqliteFiles {
  return {
    open: (n) => new pool.OpfsSAHPoolDb(`/${n}.db`) as unknown as Database,
    names: () => pool.getFileNames().map((f) => f.replace(/^\/|\.db$/g, '')),
    unlink: (n) => { pool.unlink(`/${n}.db`); },
    reserve: async (n) => { await pool.reserveMinimumCapacity(n); },
  };
}
export async function openOpfsPool(sqlite3: Sqlite3Static): Promise<SqliteFiles> {
  if (!('storage' in navigator) || !navigator.storage.getDirectory) throw new Error('OPFS unavailable');
  // preserveOnInitFailure: without it the library deletes the whole folder, every record with it, when one file cannot be opened at that moment.
  const pool = await sqlite3.installOpfsSAHPoolVfs({ name: 'sitesathi', directory: '.sitesathi', initialCapacity: 8, preserveOnInitFailure: true });
  return opfsFiles(pool);
}
export class SqliteDriver implements Driver {
  readonly kind = 'sqlite';
  #db: Database | null = null;
  constructor(private files: SqliteFiles) {}
  get db() { if (!this.#db) throw new Error('Database is not open'); return this.#db; }
  async open(name: string, create: boolean) {
    if (!create && !this.files.names().includes(name)) throw new Error('StoreMissing');
    await this.files.reserve?.(this.files.names().length + 4);
    const db = this.files.open(name);
    db.exec('PRAGMA journal_mode=TRUNCATE; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;');
    if (!create) { const chk = db.selectValue('PRAGMA quick_check(1)'); if (chk !== 'ok') { db.close(); throw new Error('StoreDamaged'); } }
    db.exec('CREATE TABLE IF NOT EXISTS rows(id TEXT PRIMARY KEY, type TEXT NOT NULL, rev INTEGER NOT NULL, json TEXT NOT NULL) WITHOUT ROWID; CREATE TABLE IF NOT EXISTS assets(digest TEXT PRIMARY KEY, mime TEXT NOT NULL, size INTEGER NOT NULL, bytes BLOB NOT NULL); CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT NOT NULL);');
    this.#db = db;
  }
  async loadAll() { return (this.db.selectValues('SELECT json FROM rows') as string[]).map((j) => JSON.parse(j) as Row); }
  async commit(b: Batch) {
    const db = this.db;
    db.transaction('IMMEDIATE', () => {
      if (!b.force) for (const p of b.puts) {
        const j = db.selectValue('SELECT json FROM rows WHERE id=?', [p.row.id]) as string | undefined;
        const cur = j ? (JSON.parse(j) as Row) : null;
        if ((cur?.rev ?? 0) !== p.expect) throw new ConflictError(p.row.id, cur);
      }
      for (const a of b.assets ?? []) db.exec({ sql: 'INSERT OR IGNORE INTO assets(digest,mime,size,bytes) VALUES(?,?,?,?)', bind: [a.digest, a.mime, a.bytes.length, a.bytes] });
      if (b.puts.length) {
        const st = db.prepare('INSERT INTO rows(id,type,rev,json) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET type=excluded.type, rev=excluded.rev, json=excluded.json');
        try { for (const p of b.puts) { st.bind([p.row.id, p.row.type, p.row.rev, JSON.stringify(p.row)]); st.stepReset(); } } finally { st.finalize(); }
      }
      for (const id of b.dels ?? []) db.exec({ sql: 'DELETE FROM rows WHERE id=?', bind: [id] });
      for (const d of b.assetDels ?? []) db.exec({ sql: 'DELETE FROM assets WHERE digest=?', bind: [d] });
      for (const [k, v] of Object.entries(b.meta ?? {})) db.exec({ sql: 'INSERT OR REPLACE INTO meta(k,v) VALUES(?,?)', bind: [k, JSON.stringify(v)] });
    });
  }
  async getAsset(digest: string) {
    const r = this.db.selectArray('SELECT mime, bytes FROM assets WHERE digest=?', [digest]);
    return r ? { digest, mime: r[0] as string, bytes: r[1] as Uint8Array } : null;
  }
  async listAssets() { return this.db.selectObjects('SELECT digest, mime, size FROM assets') as unknown as AssetInfo[]; }
  async getMeta<T>(k: string) { const v = this.db.selectValue('SELECT v FROM meta WHERE k=?', [k]) as string | undefined; return v === undefined ? undefined : (JSON.parse(v) as T); }
  async close() { this.#db?.close(); this.#db = null; }
  async list() { return this.files.names(); }
  async exists(name: string) { return this.files.names().includes(name); }
  async destroy(name: string) { this.files.unlink(name); }
}
