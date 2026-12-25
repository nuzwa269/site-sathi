/** Many separate customers on one address, one Google client and one sign-in helper, each with their own Google account, phone and computer. */
import { describe, expect, it } from 'vitest';
import { makeEngine } from './env';
import { fakeGoogle } from './fakegoogle';
import { fx } from './fx';
import { studio } from './keys';
import { inspect } from '../src/media/scan';
import { sha256 } from '../src/core/hash';
import { handle } from '../server/google.mjs';
import { directClient } from '../src/storage/client';
import { Repo, type Tx } from '../src/domain/repo';
import { addFileClip } from '../src/domain/ops';
import { makeDrive, serverToken } from '../src/sync/drive';
import { readPack } from '../src/sync/pack';
import { makeSync } from '../src/sync/service';
import { makeLicence, type Saved } from '../src/licence/licence';

const HOME = 'https://app.example', S = studio('TESTSST');
type G = ReturnType<typeof fakeGoogle>;
/** One browser: its own cookies, its own storage, and everything between the sign-in button and the files in Drive. */
async function device(g: G, kind: 'phone' | 'computer', at = () => '2026-12-25') {
  const jar = new Map<string, string>(), env = { GOOGLE_CLIENT_ID: g.client, GOOGLE_CLIENT_SECRET: g.secret }, seen: string[] = [];
  const ask = async (url: string, i: RequestInit = {}) => { const r = await handle(new Request(new URL(url, HOME), { ...i, headers: { ...(i.headers as Record<string, string>), cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } }), env, (async (_u: string, x: RequestInit) => g.token(new URLSearchParams(x.body as never))) as typeof fetch); for (const c of r.headers.getSetCookie()) { const kv = c.split(';')[0]!, n = kv.indexOf('='); if (c.includes('Max-Age=0')) jar.delete(kv.slice(0, n)); else jar.set(kv.slice(0, n), kv.slice(n + 1)); } return r; };
  const net = ((u: string, i?: RequestInit) => { if (u.startsWith('/')) return ask(u, i); seen.push(`${i?.method ?? 'GET'} ${u}`); return g.handle(new Request(u, i)); }) as typeof fetch;
  let saved: Saved | null = null; const licence = makeLicence({ prefix: S.prefix, publicKey: S.publicKey, trialDays: 14, afterTrial: 'lock', contact: '', since: '2026-12-22' }, { read: async () => (saved ? [structuredClone(saved)] : []), write: async (s) => { saved = structuredClone(s); } }, () => new Date(`${at()}T10:00:00`)); await licence.refresh();
  const e = await makeEngine('sqlite'), client = directClient(e.engine), repo = new Repo(client); await repo.load(); let token = serverToken(net); const sync = makeSync({ client, drive: makeDrive((f) => token(f), net, async () => {}), kind, name: kind, licence, projects: () => repo.list('project').length }); await sync.load();
  return { sync, repo, client, licence, jar, seen, do: async (f: (tx: Tx) => unknown) => { const tx = repo.tx(); f(tx); await tx.commit(); }, async signIn(user: string) { const r = await ask('/api/google/login'); expect((await ask(g.consent(r.headers.get('location')!, user))).headers.get('location')).toBe(`${HOME}/app/drive?g=ok`); token = serverToken(net); await sync.connect(); }, titles: () => repo.list('project').map((p) => p.d.title).sort() };
}
const project = (title: string) => (x: Tx) => x.create('project', { number: 'P-1', title, trade: 'mixed', status: 'active', site: '', currency: 'PKR' });

describe('many customers', () => {
  it('work at the same time, and each one\'s phone, computer and Drive hold only their own records', async () => {
    const g = fakeGoogle(), bytes = fx('a.png'), i = inspect(bytes) as { mime: string }, digest = `sha_${await sha256(bytes)}`;
    const all = await Promise.all(Array.from({ length: 6 }, async (_, n) => { const user = `customer${n}@example.com`, a = await device(g, 'phone'), b = await device(g, 'computer'); await a.do(project(`TEST C${n} phone`)); await a.do((x) => addFileClip(x, { digest, mime: i.mime, bytes, kind: 'png', size: bytes.length, image: true, ext: 'png', name: 'same.png', stillOnly: false } as never)); return { n, user, a, b }; }));
    await Promise.all(all.map(async ({ n, user, a, b }) => { await a.signIn(user); await b.signIn(user); await b.do(project(`TEST C${n} computer`)); await b.sync.run(); await a.sync.run(); }));
    for (const { n, user, a, b } of all) {
      for (const d of [a, b]) { expect(d.sync.get()).toMatchObject({ phase: 'idle', problem: null, email: user, toSend: 0, toFetch: 0 }); expect(d.titles()).toEqual([`TEST C${n} computer`, `TEST C${n} phone`]); expect(d.sync.get().devices).toHaveLength(2); expect((await d.client.getAsset(digest))!.bytes).toEqual(bytes); }
      const mine = [...g.files.values()].filter((f) => f.owner === user); expect(mine.filter((f) => f.appProperties.ss === 'root')).toHaveLength(1); expect(mine.filter((f) => f.appProperties.ss === 'file')).toHaveLength(1); // the same photo of two customers is two files, one in each Drive
      const packs = await Promise.all(mine.filter((f) => f.appProperties.ss === 'device').map((f) => readPack(f.bytes!, 99))); expect(packs).toHaveLength(2); for (const p of packs) { const t = JSON.stringify(p); expect(t).toContain(`TEST C${n} `); for (const o of all) if (o.n !== n) expect(t).not.toContain(`TEST C${o.n} `); }
      const ids = new Set(mine.map((f) => f.id)); for (const d of [a, b]) for (const u of d.seen) { const id = /\/files\/([^/?]+)/.exec(u)?.[1]; if (id) expect(ids.has(id), u).toBe(true); }
    }
    expect(new Set(all.flatMap(({ a, b }) => [a.licence.get().device, b.licence.get().device])).size).toBe(6); // one device code for each customer
  });
  it('a key opens both devices of the customer it was made for, and nobody else\'s', async () => {
    let day = '2026-12-25'; const at = () => day, g = fakeGoogle(), a = await device(g, 'phone', at), b = await device(g, 'computer', at), o = await device(g, 'phone', at); await a.signIn('a@example.com'); await o.signIn('o@example.com'); day = '2027-01-20'; for (const d of [a, b, o]) { await d.licence.refresh(); expect(d.licence.get().locked).toBe(true); }
    const key = S.key({ machine: a.licence.get().device, expires: '2027-12-31', issued: '2027-01-20' }); expect((await o.licence.enter(key)).problem).toBe('wrong_machine'); expect((await a.licence.enter(key)).problem).toBeNull(); await a.sync.run(); await b.signIn('a@example.com'); await o.sync.run(); expect(b.licence.get()).toMatchObject({ mode: 'key', locked: false }); expect(o.licence.get().locked).toBe(true);
  });
  it('a browser used by one customer and then signed in by another sends nothing to the second Drive', async () => { const g = fakeGoogle(), a = await device(g, 'computer'); await a.do(project('TEST first')); await a.signIn('first@example.com'); await a.signIn('second@example.com'); expect(a.sync.get()).toMatchObject({ phase: 'problem', problem: 'account', other: 'second@example.com' }); expect([...g.files.values()].filter((f) => f.owner === 'second@example.com')).toEqual([]); });
  it('a sign-in belongs to its browser alone: without that cookie there is no access', async () => { const g = fakeGoogle(), a = await device(g, 'phone'), o = await device(g, 'phone'); await a.signIn('a@example.com'); await o.signIn('o@example.com'); expect(a.jar.get('__Host-ss_google')).not.toBe(o.jar.get('__Host-ss_google')); o.jar.clear(); await o.do(project('TEST x')); g.endKeys(); await o.sync.run(); expect(o.sync.get()).toMatchObject({ phase: 'problem', problem: 'signin' }); await a.sync.run(); expect(a.sync.get().phase).toBe('idle'); });
  it('an open app that has nothing to do uses so little of Google\'s shared allowance that thousands fit', async () => {
    const g = fakeGoogle(), a = await device(g, 'phone'); await a.do(project('TEST')); await a.signIn('a@example.com'); await a.sync.run(); const n = a.seen.length; await a.sync.run();
    const units = a.seen.slice(n).reduce((s, u) => s + (/^GET .*\/files\?/.test(u) ? 100 : /alt=media/.test(u) ? 200 : /^GET/.test(u) ? 5 : 50), 0); expect(units).toBeLessThanOrEqual(110); expect(1_000_000 / (units / 2)).toBeGreaterThan(18_000); // Google, 2026-12-25: 1,000,000 units a minute for the whole app; one round every two minutes
  });
});
