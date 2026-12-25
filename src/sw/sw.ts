/// <reference lib="webworker" />
import { admitFiles } from '../media/admit';
declare const self: ServiceWorkerGlobalScope; declare const __VERSION__: string; declare const __ASSETS__: string[];
/** The app shell, and only that. No request of the operator's, no upload, backup or record is ever put in a cache. */
export const PREFIX = 'ss-shell-'; const CACHE = PREFIX + __VERSION__; const SHELL = new Set(__ASSETS__); const isApp = (p: string) => p === '/' || p === '/index.html' || p === '/app' || p.startsWith('/app/');
self.addEventListener('install', (e) => { e.waitUntil((async () => { const c = await caches.open(CACHE); await c.addAll(__ASSETS__.map((u) => new Request(u, { cache: 'reload' }))); })()); }); // all or nothing; the previous version keeps running until this one is complete
self.addEventListener('activate', (e) => { e.waitUntil((async () => { const mine = (await caches.keys()).filter((k) => k.startsWith(PREFIX)); const old = mine.filter((k) => k !== CACHE); for (const k of old.slice(0, -1)) await caches.delete(k); await self.clients.claim(); })()); });
const inShell = async (path: string) => { const c = await caches.open(CACHE); return (await c.match(path)) ?? undefined; };
const older = async (path: string) => { for (const k of (await caches.keys()).filter((x) => x.startsWith(PREFIX) && x !== CACHE)) { const r = await (await caches.open(k)).match(path); if (r) return r; } return undefined; };
/* Shared items wait in this worker's memory for one pick-up. They are lost if the worker stops, never written. */
const waiting = new Map<string, { files: File[]; text: string; at: number }>();
async function share(req: Request): Promise<Response> {
  let k = 'none';
  try { const f = await req.formData(); const files = f.getAll('files').filter((x): x is File => x instanceof File); const { admitted } = await admitFiles(files); const ok = admitted.map((a) => new File([a.bytes as Uint8Array<ArrayBuffer>], a.name, { type: a.mime })); const text = ['title', 'text', 'url'].map((n) => f.get(n)).filter((x): x is string => typeof x === 'string' && !!x.trim()).join('\n').slice(0, 100000); if (ok.length || text) { for (const [i, v] of waiting) if (Date.now() - v.at > 120000) waiting.delete(i); k = crypto.randomUUID(); waiting.set(k, { files: ok, text, at: Date.now() }); } } catch { /* the page explains that nothing arrived */ }
  return Response.redirect(`/app/share?k=${k}`, 303);
}
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url); if (u.origin !== self.location.origin) return;
  if (e.request.method === 'POST' && u.pathname === '/share-target') { e.respondWith(share(e.request)); return; }
  if (e.request.method !== 'GET') return;
  if (e.request.mode === 'navigate') { if (isApp(u.pathname)) e.respondWith(inShell('/index.html').then((r) => r ?? fetch(e.request))); return; }
  if (SHELL.has(u.pathname)) { e.respondWith(inShell(u.pathname).then((r) => r ?? fetch(e.request))); return; }
  if (u.pathname.startsWith('/assets/')) e.respondWith(older(u.pathname).then((r) => r ?? fetch(e.request)));
});
self.addEventListener('message', (e) => {
  const d = e.data as { t: string; k?: string }; const port = e.ports[0];
  if (d.t === 'activate') void self.skipWaiting();
  if (d.t === 'verify') e.waitUntil((async () => { const c = await caches.open(CACHE); const keys = new Set((await c.keys()).map((r) => new URL(r.url).pathname)); port?.postMessage({ ok: __ASSETS__.every((a) => keys.has(a)) }); })());
  if (d.t === 'claim') { const w = waiting.get(d.k ?? ''); waiting.delete(d.k ?? ''); port?.postMessage(w ? { files: w.files, text: w.text } : null); }
});
