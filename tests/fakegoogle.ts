/** A stand-in for Google: sign-in, token exchange and the part of Drive v3 the app uses, with the faults that matter. Follows Google's documentation; it is not Google. */
import { createHash, randomBytes } from 'node:crypto';
export interface FFile { id: string; name: string; mimeType: string; parents: string[]; appProperties: Record<string, string>; trashed: boolean; createdTime: string; modifiedTime: string; bytes: Uint8Array | null; owner: string }
const API = 'https://www.googleapis.com';
const say = (status: number, reason: string, message = reason) => new Response(JSON.stringify({ error: { code: status, message, errors: [{ reason, message }] } }), { status, headers: { 'Content-Type': 'application/json' } });
const find = (b: Uint8Array, s: string, from = 0) => Buffer.from(b.buffer, b.byteOffset, b.length).indexOf(s, from);

export function fakeGoogle() {
  const files = new Map<string, FFile>(), sessions = new Map<string, { file: Partial<FFile>; id?: string; total: number; got: Uint8Array[]; owner: string }>(), access = new Map<string, { user: string; until: number }>(), refresh = new Map<string, string>(), codes = new Map<string, { user: string; challenge: string; redirect: string; scope: string }>();
  let n = 0, clock: () => number = () => Date.now(); const id = (p: string) => `${p}${++n}_${randomBytes(6).toString('hex')}`, stamp = () => new Date(clock()).toISOString();
  const g = {
    files, log: [] as string[], limit: 15 * 2 ** 30, client: 'test-client.apps.googleusercontent.com', secret: 'test-secret', tokens: refresh,
    /** return a Response to stand in for the real answer, 'cut' to break the connection, or nothing */ hook: null as null | ((method: string, path: string, q: URLSearchParams) => Response | 'cut' | 'cutAfter' | undefined | void),
    time(f: () => number) { clock = f; }, key(user = 'nuzhat@example.com', seconds = 3600) { const k = id('at'); access.set(k, { user, until: clock() + seconds * 1000 }); return k; }, endKeys() { access.clear(); },
    /** What the consent page would do when the person agrees. */
    consent(url: string, user = 'nuzhat@example.com', o: { deny?: boolean; untick?: boolean } = {}) { const q = new URL(url).searchParams, back = new URL(q.get('redirect_uri')!); back.searchParams.set('state', q.get('state')!); if (o.deny) back.searchParams.set('error', 'access_denied'); else { const c = id('code'); codes.set(c, { user, challenge: q.get('code_challenge')!, redirect: q.get('redirect_uri')!, scope: o.untick ? '' : q.get('scope')! }); back.searchParams.set('code', c); } return back.toString(); },
    async token(body: URLSearchParams): Promise<Response> {
      const j = (s: number, b: object) => new Response(JSON.stringify(b), { status: s }); if (body.get('client_id') !== g.client || body.get('client_secret') !== g.secret) return j(401, { error: 'invalid_client' });
      if (body.get('grant_type') === 'authorization_code') { const c = codes.get(body.get('code') ?? ''); codes.delete(body.get('code') ?? ''); if (!c || c.redirect !== body.get('redirect_uri') || c.challenge !== createHash('sha256').update(body.get('code_verifier') ?? '').digest('base64url')) return j(400, { error: 'invalid_grant' }); const r = id('rt'); refresh.set(r, c.user); return j(200, { access_token: g.key(c.user), expires_in: 3599, refresh_token: r, scope: c.scope, token_type: 'Bearer' }); }
      const u = refresh.get(body.get('refresh_token') ?? ''); return u ? j(200, { access_token: g.key(u), expires_in: 3599, token_type: 'Bearer', scope: 'https://www.googleapis.com/auth/drive.file' }) : j(400, { error: 'invalid_grant' });
    },
    used: (user: string) => [...files.values()].filter((f) => f.owner === user).reduce((a, f) => a + (f.bytes?.length ?? 0), 0),
    live: (prop: string) => [...files.values()].filter((f) => f.appProperties.ss === prop && !gone(f)),
    async handle(r: Request): Promise<Response> {
      const u = new URL(r.url), q = u.searchParams, path = u.pathname; g.log.push(`${r.method} ${path}${q.get('uploadType') ? ` ${q.get('uploadType')}` : ''}`);
      const body = r.method === 'GET' ? new Uint8Array() : new Uint8Array(await r.arrayBuffer()); const h = g.hook?.(r.method, path, q); if (h === 'cut') throw new TypeError('Failed to fetch'); if (h instanceof Response) return h;
      const who = access.get((r.headers.get('authorization') ?? '').replace('Bearer ', '')); if (!who || who.until < clock()) return say(401, 'authError', 'Invalid Credentials');
      const out = await g.answer(r, u, body, who.user); if (h === 'cutAfter') throw new TypeError('Failed to fetch'); return out;
    },
    async answer(r: Request, u: URL, body: Uint8Array, user: string): Promise<Response> {
      const q = u.searchParams, path = u.pathname, show = (f: FFile) => ({ id: f.id, name: f.name, trashed: gone(f), parents: f.parents, appProperties: f.appProperties, createdTime: f.createdTime, modifiedTime: f.modifiedTime, ...(f.bytes ? { size: String(f.bytes.length), md5Checksum: createHash('md5').update(f.bytes).digest('hex') } : {}) }), ok = (b: object) => Response.json(b);
      const write = (m: Partial<FFile>, bytes: Uint8Array | null, old?: string) => {
        const was = old ? files.get(old) : undefined; if (old && (!was || was.owner !== user)) return say(404, 'notFound'); if (bytes && g.used(user) - (was?.bytes?.length ?? 0) + bytes.length > g.limit) return say(403, 'storageQuotaExceeded', "The user's Drive storage quota has been exceeded.");
        for (const [k, v] of Object.entries(m.appProperties ?? {})) if (Buffer.byteLength(k) + Buffer.byteLength(String(v)) > 124) return say(400, 'invalid', 'property too long');
        if (!was) for (const p of m.parents ?? []) if (!files.has(p)) return say(404, 'notFound');
        const f: FFile = was ?? { id: id('f'), name: 'Untitled', mimeType: 'application/octet-stream', parents: ['root'], appProperties: {}, trashed: false, createdTime: stamp(), modifiedTime: '', bytes: null, owner: user };
        if (m.name !== undefined) f.name = m.name; if (m.mimeType) f.mimeType = m.mimeType; if (m.parents && !was) f.parents = m.parents; if (m.appProperties) f.appProperties = { ...f.appProperties, ...m.appProperties }; if (m.trashed !== undefined) f.trashed = m.trashed; if (bytes) f.bytes = bytes; f.modifiedTime = stamp(); files.set(f.id, f); return ok(show(f));
      };
      if (path === '/drive/v3/about') return ok({ user: { permissionId: createHash('md5').update(user).digest('hex'), emailAddress: user }, storageQuota: { limit: String(g.limit), usage: String(g.used(user)) } });
      const up = /^\/upload\/drive\/v3\/files(?:\/([^/]+))?$/.exec(path), one = /^\/drive\/v3\/files\/([^/]+)$/.exec(path);
      if (up && q.get('uploadType') === 'multipart') {
        if (body.length > 5 * 1024 * 1024 + 4096) return say(413, 'uploadTooLarge'); const b = /boundary=(.+)$/.exec(r.headers.get('content-type') ?? '')![1]!; const a = find(body, '\r\n\r\n') + 4, z = find(body, `\r\n--${b}`, a), c = find(body, '\r\n\r\n', z) + 4, e = Buffer.from(body.buffer, body.byteOffset, body.length).lastIndexOf(`\r\n--${b}--`);
        return write(JSON.parse(new TextDecoder().decode(body.subarray(a, z))) as Partial<FFile>, body.slice(c, e), up[1]);
      }
      if (up && q.get('uploadType') === 'resumable' && !q.get('upload_id')) { const s = id('up'); sessions.set(s, { file: JSON.parse(new TextDecoder().decode(body)) as Partial<FFile>, id: up[1], total: Number(r.headers.get('x-upload-content-length')), got: [], owner: user }); return new Response('', { status: 200, headers: { Location: `${API}${path}?uploadType=resumable&upload_id=${s}` } }); }
      if (up && r.method === 'PUT') {
        const s = sessions.get(q.get('upload_id') ?? ''); if (!s) return say(404, 'notFound'); const have = () => s.got.reduce((a, x) => a + x.length, 0), m = /bytes (?:(\d+)-(\d+)|\*)\/(\d+)/.exec(r.headers.get('content-range') ?? '')!;
        if (m[1] !== undefined) { if (Number(m[1]) !== have()) return say(400, 'badRequest', 'wrong offset'); if ((body.length % 262144) && Number(m[2]) + 1 !== s.total) return say(400, 'badRequest', 'chunk size'); s.got.push(body); }
        if (have() < s.total) return new Response(null, { status: 308, headers: have() ? { Range: `bytes=0-${have() - 1}` } : {} }); return write(s.file, new Uint8Array(Buffer.concat(s.got)), s.id);
      }
      if (path === '/drive/v3/files' && r.method === 'POST') return write(JSON.parse(new TextDecoder().decode(body)) as Partial<FFile>, null);
      if (path === '/drive/v3/files') {
        const v = /value='([^']*)'/.exec(q.get('q') ?? '')?.[1], l = [...files.values()].filter((f) => f.owner === user && f.appProperties.ss === v && !gone(f)), at = Number(q.get('pageToken') ?? 0), size = Math.min(g.page, Number(q.get('pageSize'))); return ok({ files: l.slice(at, at + size).map(show), ...(at + size < l.length ? { nextPageToken: String(at + size) } : {}) });
      }
      if (one) { const f = files.get(one[1]!); if (!f || f.owner !== user) return say(404, 'notFound'); if (q.get('alt') === 'media') return new Response(f.bytes as Uint8Array<ArrayBuffer>); if (r.method === 'PATCH') return write(JSON.parse(new TextDecoder().decode(body)) as Partial<FFile>, null, f.id); return ok(show(f)); }
      return say(404, 'notFound');
    },
    page: 100,
  };
  const gone = (f: FFile): boolean => f.trashed || f.parents.some((p) => { const x = files.get(p); return !!x && gone(x); });
  return g;
}
export type FakeGoogle = ReturnType<typeof fakeGoogle>;
