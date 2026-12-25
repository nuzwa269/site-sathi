import type { Row } from '../core/schema';
import { type AssetInfo, type AssetRow, type Batch, ConflictError, type Driver } from './driver';
const PRE = 'sitesathi-ds-';
export const req = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error ?? new Error('IndexedDB request failed')); });
export const done = (t: IDBTransaction) => new Promise<void>((ok, no) => { t.oncomplete = () => ok(); t.onabort = () => no(t.error ?? new Error('Aborted')); t.onerror = () => { /* abort follows */ }; });
const NAMES = 'sitesathi-ds-names';
async function names(): Promise<IDBDatabase> { const r = indexedDB.open(NAMES, 1); r.onupgradeneeded = () => r.result.createObjectStore('n'); return req(r); }

export class IdbDriver implements Driver {
  readonly kind = 'idb';
  #db: IDBDatabase | null = null;
  get db() { if (!this.#db) throw new Error('Database is not open'); return this.#db; }
  async open(name: string, create: boolean) {
    if (!create && !(await this.exists(name))) throw new Error('StoreMissing');
    const r = indexedDB.open(PRE + name, 1);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('rows', { keyPath: 'id' }); d.createObjectStore('assets', { keyPath: 'digest' }); d.createObjectStore('info', { keyPath: 'digest' }); d.createObjectStore('meta'); };
    this.#db = await req(r);
    this.#db.onversionchange = () => { this.#db?.close(); this.#db = null; };
    const n = await names(); const t = n.transaction('n', 'readwrite'); t.objectStore('n').put(1, name); await done(t); n.close();
  }
  async loadAll() { return req(this.db.transaction('rows').objectStore('rows').getAll() as IDBRequest<Row[]>); }
  async commit(b: Batch) {
    let t: IDBTransaction;
    try { t = this.db.transaction(['rows', 'assets', 'info', 'meta'], 'readwrite', { durability: 'strict' }); } catch { t = this.db.transaction(['rows', 'assets', 'info', 'meta'], 'readwrite'); }
    const fin = done(t); fin.catch(() => {});
    const rows = t.objectStore('rows');
    try {
      if (!b.force) for (const p of b.puts) {
        const cur = (await req(rows.get(p.row.id))) as Row | undefined;
        if ((cur?.rev ?? 0) !== p.expect) throw new ConflictError(p.row.id, cur ?? null);
      }
      for (const a of b.assets ?? []) { t.objectStore('assets').put({ digest: a.digest, mime: a.mime, bytes: a.bytes }); t.objectStore('info').put({ digest: a.digest, mime: a.mime, size: a.bytes.length }); }
      for (const p of b.puts) rows.put(p.row);
      for (const id of b.dels ?? []) rows.delete(id);
      for (const d of b.assetDels ?? []) { t.objectStore('assets').delete(d); t.objectStore('info').delete(d); }
      for (const [k, v] of Object.entries(b.meta ?? {})) t.objectStore('meta').put(v, k);
    } catch (e) { try { t.abort(); } catch { /* already finished */ } throw e; }
    await fin;
  }
  async getAsset(digest: string) { return ((await req(this.db.transaction('assets').objectStore('assets').get(digest))) as AssetRow | undefined) ?? null; }
  async listAssets() { return req(this.db.transaction('info').objectStore('info').getAll() as IDBRequest<AssetInfo[]>); }
  async getMeta<T>(k: string) { return (await req(this.db.transaction('meta').objectStore('meta').get(k))) as T | undefined; }
  async close() { this.#db?.close(); this.#db = null; }
  async list() { const n = await names(); const k = await req(n.transaction('n').objectStore('n').getAllKeys()); n.close(); return k.map(String); }
  async exists(name: string) { return (await this.list()).includes(name); }
  async destroy(name: string) {
    await new Promise<void>((ok, no) => { const r = indexedDB.deleteDatabase(PRE + name); r.onsuccess = () => ok(); r.onerror = () => no(r.error); r.onblocked = () => no(new Error('Blocked')); });
    const n = await names(); const t = n.transaction('n', 'readwrite'); t.objectStore('n').delete(name); await done(t); n.close();
  }
}
