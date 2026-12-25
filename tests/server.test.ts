import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { handle, SCOPE, seal, unseal } from '../server/google.mjs';
import { fakeGoogle } from './fakegoogle';
import { DriveError, serverToken } from '../src/sync/drive';

const HOME = 'https://site-sathi.example';
/** A browser that keeps cookies the way the rules on them say. */
function browser(g = fakeGoogle(), env: Record<string, string | undefined> = { GOOGLE_CLIENT_ID: g.client, GOOGLE_CLIENT_SECRET: g.secret }) {
  const jar = new Map<string, string>(), sent: string[] = [];
  const net = (async (_u: string, i: RequestInit) => { sent.push(String(i.body)); return g.token(new URLSearchParams(i.body as never)); }) as typeof fetch;
  const go = async (path: string, i: RequestInit & { headers?: Record<string, string> } = {}) => { const r = await handle(new Request(path.startsWith('http') ? path : HOME + path, { ...i, redirect: 'manual', headers: { ...i.headers, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } }), env, net); for (const c of r.headers.getSetCookie()) { const [kv, ...at] = c.split('; '), k = kv!.slice(0, kv!.indexOf('=')); expect(k.startsWith('__Host-')).toBe(true); expect(at).toEqual(expect.arrayContaining(['Path=/', 'Secure', 'HttpOnly'])); expect(c).not.toContain('Domain'); if (at.includes('Max-Age=0')) jar.delete(k); else jar.set(k, kv!.slice(kv!.indexOf('=') + 1)); } expect(r.headers.get('cache-control')).toBe('no-store'); return r; };
  const post = (a: string, h: Record<string, string> = { 'X-Site-Sathi': '1' }) => go(`/api/google/${a}`, { method: 'POST', headers: h });
  return { g, jar, sent, go, post, async signIn(o: Parameters<typeof g.consent>[2] = {}) { const r = await go('/api/google/login'); return (await go(g.consent(r.headers.get('location')!, 'nuzhat@example.com', o))).headers.get('location')!; } };
}
describe('the sign-in helper on the server', () => {
  it('asks Google for the narrowest access, with a one-time state and proof', async () => { const b = browser(), r = await b.go('/api/google/login'); expect(r.status).toBe(302); const u = new URL(r.headers.get('location')!); expect(u.origin + u.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth'); expect(Object.fromEntries(u.searchParams)).toMatchObject({ scope: SCOPE, redirect_uri: `${HOME}/api/google/callback`, access_type: 'offline', response_type: 'code', code_challenge_method: 'S256' }); expect(SCOPE).toBe('https://www.googleapis.com/auth/drive.file'); expect(u.toString()).not.toContain('test-secret'); const s = u.searchParams.get('state'); expect(new URL((await b.go('/api/google/login')).headers.get('location')!).searchParams.get('state')).not.toBe(s); });
  it('signing in once gives access keys again and again, and no page ever sees the long-lived one', async () => {
    const b = browser(); expect(await b.signIn()).toBe(`${HOME}/app/drive?g=ok`); expect([...b.jar.keys()]).toEqual(['__Host-ss_google']); const long = [...b.g.tokens.keys()][0]!; expect(b.jar.get('__Host-ss_google')).not.toContain(long);
    for (let i = 0; i < 3; i++) { const r = await b.post('token'), t = await r.text(); expect(r.status).toBe(200); expect(t).not.toContain(long); expect(JSON.parse(t)).toMatchObject({ seconds: 3599 }); } await b.post('logout'); expect(b.jar.size).toBe(0); expect((await b.post('token')).status).toBe(401); expect(b.g.tokens.size).toBe(1); // the other device stays signed in
  });
  it('names what went wrong and goes back to the app', async () => {
    const b = browser(); expect(await b.signIn({ deny: true })).toBe(`${HOME}/app/drive?g=denied`); expect(await b.signIn({ untick: true })).toBe(`${HOME}/app/drive?g=scope`); expect(b.jar.size).toBe(0);
    const r = await b.go('/api/google/login'), back = b.g.consent(r.headers.get('location')!); const other = browser(b.g); expect((await other.go(back)).headers.get('location')).toBe(`${HOME}/app/drive?g=expired`); await b.go(back); expect((await b.go(back)).headers.get('location')).toBe(`${HOME}/app/drive?g=expired`);
    for (const env of [{}, { GOOGLE_CLIENT_ID: 'x' }]) { const n = browser(fakeGoogle(), env); expect((await n.go('/api/google/login')).headers.get('location')).toBe(`${HOME}/app/drive?g=setup`); expect((await n.post('token')).status).toBe(503); } const w = browser(fakeGoogle(), { GOOGLE_CLIENT_ID: 'test-client.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'wrong' }); expect(await w.signIn()).toBe(`${HOME}/app/drive?g=setup`);
  });
  it('access taken away in the Google account ends the sign-in', async () => { const b = browser(); await b.signIn(); b.g.tokens.clear(); expect((await b.post('token')).status).toBe(401); expect(b.jar.size).toBe(0); });
  it('other sites cannot use it', async () => { const b = browser(); await b.signIn(); for (const h of [{}, { 'X-Site-Sathi': '1', 'sec-fetch-site': 'cross-site' }, { 'X-Site-Sathi': '1', origin: 'https://evil.example' }] as Record<string, string>[]) for (const a of ['token', 'logout']) expect((await b.post(a, h)).status).toBe(403); expect((await b.go('/api/google/token')).status).toBe(404); expect((await b.go('/api/google/other')).status).toBe(404); });
  it('a changed cookie or another secret opens nothing', () => { const s = seal({ t: 'x' }, 'one'); expect(unseal(s, 'one')).toEqual({ t: 'x' }); expect(unseal(s, 'two')).toBeNull(); expect(unseal(`${s.slice(0, -3)}AAA`, 'one')).toBeNull(); expect(unseal('', 'one')).toBeNull(); expect(unseal(s.slice(0, 24), 'one')).toBeNull(); });
  it('no secret is written in the source', () => { for (const f of ['server/google.mjs', 'api/google/[action].mjs', 'src/sync/drive.ts', 'src/sync/service.ts', 'vercel.json']) expect(readFileSync(f, 'utf8')).not.toMatch(/GOCSPX-|\d{6,}-\w+\.apps\.googleusercontent\.com|AIza/); });
});
describe('access keys in the page', () => {
  it('are asked for once, kept until they run out, and renewed on request', async () => { let n = 0; const t = serverToken((async () => Response.json({ token: `k${++n}`, seconds: 3600 })) as unknown as typeof fetch); expect(await Promise.all([t(false), t(false)])).toEqual(['k1', 'k1']); expect(await t(false)).toBe('k1'); expect(await t(true)).toBe('k2'); expect(await t(false)).toBe('k2'); });
  it.each([[401, 'signin'], [503, 'setup'], [404, 'setup'], [502, 'server']])('answer %i means %s', async (status, fault) => { const t = serverToken((async () => new Response('{}', { status })) as unknown as typeof fetch); await expect(t(false)).rejects.toMatchObject({ fault }); });
  it('no connection is said as such', async () => { await expect(serverToken((async () => { throw new TypeError('x'); }) as unknown as typeof fetch)(false)).rejects.toBeInstanceOf(DriveError); });
});
