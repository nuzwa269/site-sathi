import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import { openOpfsPool, SqliteDriver } from '../src/storage/sqliteDriver';
/** A small in-memory OPFS with exclusive file handles, enough for the real SQLite file pool of the browser build. */
class Sync {
  constructor(private f: File_) { f.locked = true; }
  read(b: Uint8Array, o?: { at?: number }) { const u = new Uint8Array(b.buffer, b.byteOffset, b.byteLength), at = o?.at ?? 0, s = this.f.data.subarray(at, at + u.length); u.set(s); return s.length; }
  write(b: Uint8Array, o?: { at?: number }) { const u = new Uint8Array(b.buffer, b.byteOffset, b.byteLength), at = o?.at ?? 0; if (at + u.length > this.f.data.length) this.truncate(at + u.length); this.f.data.set(u, at); return u.length; }
  truncate(n: number) { const d = new Uint8Array(n); d.set(this.f.data.subarray(0, n)); this.f.data = d; }
  getSize() { return this.f.data.length; } flush() {} close() { this.f.locked = false; }
}
class File_ {
  kind = 'file'; data = new Uint8Array(0); locked = false; busyOnce = false;
  async createSyncAccessHandle() { if (this.locked || this.busyOnce) { this.busyOnce = false; throw Object.assign(new Error('Access Handles cannot be created'), { name: 'NoModificationAllowedError' }); } return new Sync(this); }
}
class Dir {
  kind = 'directory'; m = new Map<string, Dir | File_>(); constructor(public name = '') {}
  async getDirectoryHandle(n: string, o?: { create?: boolean }) { if (!this.m.has(n)) { if (!o?.create) throw new Error('NotFound'); this.m.set(n, new Dir(n)); } return this.m.get(n) as Dir; }
  async getFileHandle(n: string, o?: { create?: boolean }) { if (!this.m.has(n)) { if (!o?.create) throw new Error('NotFound'); this.m.set(n, new File_()); } return this.m.get(n) as File_; }
  async removeEntry(n: string) { this.m.delete(n); }
  files(): File_[] { return [...this.m.values()].flatMap((x) => (x instanceof Dir ? x.files() : [x])); }
  async *[Symbol.asyncIterator]() { for (const e of [...this.m]) yield e; }
}
const dist = new URL('../node_modules/@sqlite.org/sqlite-wasm/dist/', import.meta.url); let root: Dir;
/** What a new page load gets: a new worker, so a new SQLite, on the same files. Handles of the page before are free again. */
async function load(): Promise<Sqlite3Static> {
  for (const f of root.files()) f.locked = false;
  const { default: init } = (await import(/* @vite-ignore */ new URL('index.mjs', dist).href)) as { default: (o: unknown) => Promise<Sqlite3Static> };
  return init({ instantiateWasm: (i: WebAssembly.Imports, ok: (x: WebAssembly.Instance) => void) => { void WebAssembly.instantiate(readFileSync(new URL('sqlite3.wasm', dist)), i).then((r) => ok(r.instance)); return {}; } });
}
describe('database files when the browser will not hand one over', () => {
  beforeEach(() => { root = new Dir(); vi.stubGlobal('FileSystemHandle', class {}); vi.stubGlobal('FileSystemDirectoryHandle', Dir); vi.stubGlobal('FileSystemFileHandle', File_); vi.stubGlobal('navigator', { storage: { getDirectory: async () => root } }); vi.spyOn(console, 'error').mockImplementation(() => {}); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  async function written() { const d = new SqliteDriver(await openOpfsPool(await load())); await d.open('ds-a', true); await d.commit({ puts: [], meta: { mark: 'kept' } }); await d.close(); }
  const mark = async (s: Sqlite3Static) => { const d = new SqliteDriver(await openOpfsPool(s)); await d.open('ds-a', false); return d.getMeta('mark'); };
  it('they are there after an ordinary restart', async () => { await written(); expect(await mark(await load())).toBe('kept'); });
  it('one file busy for a moment: the start fails, nothing is deleted, and the next try opens it', async () => {
    await written(); const n = root.files().length; root.files()[0]!.busyOnce = true;
    await expect(openOpfsPool(await load())).rejects.toThrow('Access Handles'); expect(root.files().length).toBe(n);
    expect(await mark(await load())).toBe('kept');
  });
  it('without our setting the library deletes every file in that case, which is why it is set', async () => {
    await written(); root.files()[0]!.busyOnce = true; await expect((await load()).installOpfsSAHPoolVfs({ name: 'sitesathi', directory: '.sitesathi', initialCapacity: 8 })).rejects.toThrow('Access Handles');
    expect(root.files()).toEqual([]); await expect(mark(await load())).rejects.toThrow('StoreMissing');
  });
});
