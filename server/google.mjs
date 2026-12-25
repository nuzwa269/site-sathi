/**
 * The only part of Site Sathi that runs on a server: it turns a Google sign-in into short-lived access for this browser.
 *
 * It stores nothing. The long-lived Google key is sealed (AES-256-GCM) and kept in a cookie of the person's own browser that no page script can read.
 * No record, photo or file ever passes through here: the browser talks to Drive directly.
 *
 * Needs two settings on the host: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET. Never write them into this repository.
 */
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';

/** Only files that this app made itself. Nothing else in the person's Drive can be read, listed or changed with it. */
export const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const STATE = '__Host-ss_state', KEEP = '__Host-ss_google', YEAR = 400 * 86400;
const keyOf = (secret) => Buffer.from(hkdfSync('sha256', secret, 'site-sathi', 'cookie v1', 32));
export function seal(value, secret) { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', keyOf(secret), iv), b = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), b]).toString('base64url'); }
export function unseal(text, secret) { try { const b = Buffer.from(text, 'base64url'), d = createDecipheriv('aes-256-gcm', keyOf(secret), b.subarray(0, 12), { authTagLength: 16 }); d.setAuthTag(b.subarray(12, 28)); return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8')); } catch { return null; } }
const cookies = (r) => Object.fromEntries((r.headers.get('cookie') ?? '').split(/;\s*/).filter(Boolean).map((c) => { const i = c.indexOf('='); return [c.slice(0, i), c.slice(i + 1)]; }));
const cookie = (name, value, age, site) => `${name}=${value}; Path=/; Max-Age=${age}; Secure; HttpOnly; SameSite=${site}`;
const json = (status, body, set = []) => { const h = new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); for (const s of set) h.append('Set-Cookie', s); return new Response(JSON.stringify(body), { status, headers: h }); };
const move = (to, set = []) => { const h = new Headers({ Location: to, 'Cache-Control': 'no-store' }); for (const s of set) h.append('Set-Cookie', s); return new Response(null, { status: 302, headers: h }); };

/** `env` and `net` are given by the tests. */
export async function handle(request, env = process.env, net = fetch) {
  const url = new URL(request.url), action = url.pathname.replace(/\/$/, '').split('/').pop();
  const id = (env.GOOGLE_CLIENT_ID ?? '').trim(), secret = (env.GOOGLE_CLIENT_SECRET ?? '').trim(), ready = !!id && !!secret;
  const back = (code, set) => move(`${url.origin}/app/drive?g=${code}`, [cookie(STATE, '', 0, 'Lax'), ...(set ?? [])]);
  const askGoogle = async (form) => { const r = await net(env.GOOGLE_TOKEN_URL ?? 'https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: id, client_secret: secret, ...form }) }); return { status: r.status, body: await r.json().catch(() => ({})) }; };

  if (request.method === 'GET' && action === 'login') {
    if (!ready) return back('setup');
    const state = randomBytes(24).toString('base64url'), verifier = randomBytes(48).toString('base64url');
    const q = new URLSearchParams({ client_id: id, redirect_uri: `${url.origin}/api/google/callback`, response_type: 'code', scope: SCOPE, access_type: 'offline', prompt: 'consent select_account', state, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
    return move(`${env.GOOGLE_AUTH_URL ?? 'https://accounts.google.com/o/oauth2/v2/auth'}?${q}`, [cookie(STATE, seal({ state, verifier, at: Date.now() }, secret), 900, 'Lax')]);
  }
  if (request.method === 'GET' && action === 'callback') {
    if (!ready) return back('setup');
    const s = unseal(cookies(request)[STATE] ?? '', secret);
    if (!s || !url.searchParams.get('state') || s.state !== url.searchParams.get('state') || Date.now() - s.at > 900000) return back('expired');
    if (url.searchParams.get('error')) return back(url.searchParams.get('error') === 'access_denied' ? 'denied' : 'failed');
    const code = url.searchParams.get('code'); if (!code) return back('failed');
    let r; try { r = await askGoogle({ grant_type: 'authorization_code', code, code_verifier: s.verifier, redirect_uri: `${url.origin}/api/google/callback` }); } catch { return back('failed'); }
    if (r.status !== 200) return back(r.body.error === 'invalid_client' ? 'setup' : 'failed');
    if (!String(r.body.scope ?? '').split(' ').includes(SCOPE)) return back('scope'); // the box for Drive was left unticked
    if (!r.body.refresh_token) return back('failed');
    return back('ok', [cookie(KEEP, seal({ t: r.body.refresh_token }, secret), YEAR, 'Strict')]);
  }
  // From here on only this app's own pages: a form or a link on another site cannot send this header.
  if (request.method === 'POST' && (action === 'token' || action === 'logout')) {
    if (request.headers.get('x-site-sathi') !== '1' || !['same-origin', null].includes(request.headers.get('sec-fetch-site')) || (request.headers.get('origin') ?? url.origin) !== url.origin) return json(403, { error: 'refused' });
    if (action === 'logout') return json(200, {}, [cookie(KEEP, '', 0, 'Strict')]);
    if (!ready) return json(503, { error: 'setup' });
    const k = unseal(cookies(request)[KEEP] ?? '', secret); if (!k?.t) return json(401, { error: 'signin' });
    let r; try { r = await askGoogle({ grant_type: 'refresh_token', refresh_token: k.t }); } catch { return json(502, { error: 'google' }); }
    if (r.status === 200 && r.body.access_token) return json(200, { token: r.body.access_token, seconds: Number(r.body.expires_in) || 3600 }, [cookie(KEEP, seal({ t: r.body.refresh_token ?? k.t }, secret), YEAR, 'Strict')]);
    if (r.body.error === 'invalid_grant') return json(401, { error: 'signin' }, [cookie(KEEP, '', 0, 'Strict')]);
    if (r.body.error === 'invalid_client' || r.body.error === 'unauthorized_client') return json(503, { error: 'setup' });
    return json(502, { error: 'google' });
  }
  return json(404, { error: 'unknown' });
}
