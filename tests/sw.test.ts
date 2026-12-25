/** Runs the service worker source against a small stand-in for its global scope. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { file, fx } from './fx';
type H = (e: Record<string, unknown>) => void;
class MemCache { m = new Map<string, Response>(); async addAll(l: Request[]) { const rs = await Promise.all(l.map(async (r) => { const x = await fetch(r); if (!x.ok) throw new TypeError('bad'); return [new URL(r.url).pathname, x] as const; })); for (const [k, v] of rs) this.m.set(k, v); } async match(k: string) { return this.m.get(k)?.clone(); } async keys() { return [...this.m.keys()].map((k) => new Request(`https://app.test${k}`)); } }
let stores: Map<string, MemCache>, on: Record<string, H>, net: Map<string, string>, asked: string[], skipped = 0;
const ASSETS = ['/index.html', '/assets/app-1.js', '/fonts/a.ttf'];
async function boot(version: string, assets = ASSETS) {
  on = {}; vi.resetModules(); const g = globalThis as Record<string, unknown>; g.__VERSION__ = version; g.__ASSETS__ = assets; const R = globalThis.Request;
  g.self = { addEventListener: (t: string, f: H) => { on[t] = f; }, location: new URL('https://app.test/sw.js'), clients: { claim: async () => {} }, skipWaiting: async () => { skipped++; } };
  if (!(R as unknown as { patched?: boolean }).patched) { const P = class extends R { constructor(i: RequestInfo | URL, o?: RequestInit) { super(typeof i === 'string' && i.startsWith('/') ? `https://app.test${i}` : i, o); } }; (P as unknown as { patched: boolean }).patched = true; g.Request = P; }
  g.caches = { open: async (n: string) => { if (!stores.has(n)) stores.set(n, new MemCache()); return stores.get(n)!; }, keys: async () => [...stores.keys()], delete: async (n: string) => stores.delete(n) };
  g.fetch = async (r: Request | string) => { const p = new URL(typeof r === 'string' ? r : r.url).pathname; asked.push(p); const b = net.get(p); if (b === undefined) return new Response('no', { status: 404 }); return new Response(b); }; await import('../src/sw/sw');
}
const wait = async (t: string, extra: object = {}) => { let p: unknown; on[t]!({ waitUntil: (x: unknown) => { p = x; }, ports: [], ...extra }); await p; };
const get = async (path: string, o: { mode?: string; method?: string; origin?: string } = {}) => { let p: Promise<Response> | undefined; on.fetch!({ request: { url: `${o.origin ?? 'https://app.test'}${path}`, method: o.method ?? 'GET', mode: o.mode ?? 'cors' }, respondWith: (x: Promise<Response>) => { p = x; } }); return p; };
beforeEach(() => { stores = new Map(); asked = []; skipped = 0; net = new Map(ASSETS.map((a) => [a, `v1 ${a}`])); });
describe('service worker', () => {
  it('T01/T35 caches exactly the listed shell files and answers every app address offline', async () => {
    await boot('one'); await wait('install'); await wait('activate'); expect([...stores.get('ss-shell-one')!.m.keys()].sort()).toEqual([...ASSETS].sort()); net.clear(); asked = [];
    for (const p of ['/', '/app', '/app/project/prj_x/clips?room=z']) expect(await (await get(p, { mode: 'navigate' }))!.text()).toBe('v1 /index.html'); expect(await (await get('/assets/app-1.js'))!.text()).toBe('v1 /assets/app-1.js'); expect(asked).toEqual([]);
  });
  it('leaves other pages, other sites and other methods alone, and never adds to the cache', async () => {
    await boot('one'); await wait('install'); expect(await get('/nothing', { mode: 'navigate' })).toBeUndefined(); expect(await get('/x.js', { origin: 'https://other.test' })).toBeUndefined(); expect(await get('/app/', { method: 'POST' })).toBeUndefined(); expect(await get('/backup.ssdb')).toBeUndefined();
    const r = await get('/assets/gone.js'); expect(r!.status).toBe(404); expect(stores.get('ss-shell-one')!.m.size).toBe(ASSETS.length);
  });
  it('an incomplete download never replaces a working version', async () => {
    await boot('one'); await wait('install'); await wait('activate'); net = new Map([['/index.html', 'v2']]); await boot('two'); await expect(wait('install')).rejects.toThrow(); expect(stores.get('ss-shell-one')!.m.size).toBe(ASSETS.length); expect(skipped).toBe(0);
  });
  it('T23 a new version waits for permission, and an open page still finds its old files', async () => {
    await boot('one'); await wait('install'); await wait('activate'); const next = ['/index.html', '/assets/app-2.js']; net = new Map(next.map((a) => [a, `v2 ${a}`])); await boot('two', next); await wait('install'); expect(skipped).toBe(0); await wait('activate'); expect(await (await get('/assets/app-1.js'))!.text()).toBe('v1 /assets/app-1.js'); expect(await (await get('/', { mode: 'navigate' }))!.text()).toBe('v2 /index.html'); on.message!({ data: { t: 'activate' }, ports: [] }); expect(skipped).toBe(1);
    await boot('three', next); await wait('install'); await wait('activate'); expect([...stores.keys()].sort()).toEqual(['ss-shell-three', 'ss-shell-two']);
  });
  it('T15 shared items: still pictures wait in memory once, video never does, nothing is cached', async () => {
    await boot('one'); await wait('install'); const f = new FormData(); f.append('title', 'Door'); f.append('files', file(fx('plain.jpg'), 'a.jpg', 'image/jpeg')); f.append('files', file(fx('v.mp4'), 'b.jpg', 'image/jpeg')); let p: Promise<Response> | undefined; on.fetch!({ request: { url: 'https://app.test/share-target', method: 'POST', mode: 'navigate', formData: async () => f }, respondWith: (x: Promise<Response>) => { p = x; } });
    const real = Response.redirect; Response.redirect = ((u: string, s: number) => new Response(null, { status: s, headers: { location: u } })) as never; const r = await p!.catch(async () => { throw new Error('redirect'); }); Response.redirect = real; expect(r.status).toBe(303); const k = new URL(r.headers.get('location')!, 'https://app.test').searchParams.get('k')!; expect(r.headers.get('location')).not.toMatch(/Door|jpg/);
    const claim = () => { let got: unknown; on.message!({ data: { t: 'claim', k }, ports: [{ postMessage: (x: unknown) => { got = x; } }] }); return got as { files: File[]; text: string } | null; }; const a = claim()!; expect(a.files.map((x) => x.name)).toEqual(['a.jpg']); expect(a.text).toBe('Door'); expect(claim()).toBeNull(); expect(stores.get('ss-shell-one')!.m.size).toBe(ASSETS.length);
  });
  it('reports readiness from what is really in the cache', async () => { await boot('one'); await wait('install'); const ask = async () => { let got: unknown; await wait('message', { data: { t: 'verify' }, ports: [{ postMessage: (x: unknown) => { got = x; } }] }); return got; }; expect(await ask()).toEqual({ ok: true }); stores.get('ss-shell-one')!.m.delete('/fonts/a.ttf'); expect(await ask()).toEqual({ ok: false }); });
});
