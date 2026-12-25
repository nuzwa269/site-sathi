/// <reference lib="webworker" />
import sqlite3Init from '@sqlite.org/sqlite-wasm';
import { type BootMarker, type BootStore, Engine } from './engine';
import { done, IdbDriver, req } from './idbDriver';
import { openOpfsPool, SqliteDriver, type SqliteFiles } from './sqliteDriver';
import { Host, packError } from './host';
declare const self: DedicatedWorkerGlobalScope;
const bootDb = async () => { const r = indexedDB.open('sitesathi-boot', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); return req(r); };
const boot: BootStore = {
  async get() { const d = await bootDb(); try { return ((await req(d.transaction('kv').objectStore('kv').get('marker'))) as BootMarker | undefined) ?? null; } finally { d.close(); } },
  async set(m) { const d = await bootDb(); try { const t = d.transaction('kv', 'readwrite', { durability: 'strict' }); t.objectStore('kv').put(m, 'marker'); await done(t); } finally { d.close(); } },
};
let files: Promise<SqliteFiles> | null = null;
const sqliteFiles = () => (files ??= sqlite3Init().then(openOpfsPool).catch((e) => { files = null; throw e; }));
const canOpfs = typeof FileSystemFileHandle !== 'undefined' && 'createSyncAccessHandle' in FileSystemFileHandle.prototype;
const engine = new Engine({
  idb: () => new IdbDriver(), sqlite: canOpfs ? async () => new SqliteDriver(await sqliteFiles()) : null, boot,
  estimate: async () => { const e = await navigator.storage?.estimate?.(); return e ? { usage: e.usage ?? 0, quota: e.quota ?? 0 } : null; },
});
const bc = 'BroadcastChannel' in self ? new BroadcastChannel('sitesathi') : null;
const host = new Host(engine, { post: (m) => { bc?.postMessage(m); }, set onmessage(f: ((m: unknown) => void) | null) { if (bc) bc.onmessage = (e) => f?.(e.data); }, get onmessage() { return null; } }, {
  hold(name, steal, owned, lost) {
    if (!navigator.locks) { void owned(); return; }
    navigator.locks.request(name, steal ? { steal: true } : {}, async () => { await owned(); await new Promise(() => {}); }).catch(() => lost());
  },
});
host.onEvent = (e) => self.postMessage({ t: 'event', e });
self.onmessage = async (ev: MessageEvent<{ id: number; m: string; a: unknown[] }>) => {
  const { id, m, a } = ev.data;
  if (m === 'cancel') { host.cancel(String(a[0])); return; }
  if (m === 'takeOver') { host.takeOver(); return; }
  try { self.postMessage({ t: 'reply', id, ok: true, v: await host.call(m, a) }); } catch (e) { self.postMessage({ t: 'reply', id, ok: false, v: packError(e) }); }
};
