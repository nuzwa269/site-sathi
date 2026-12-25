/** Google Drive, as far as this app needs it (REST v3). Only files made by this app are visible to it (scope drive.file). */
export type DriveFault = 'offline' | 'signin' | 'setup' | 'full' | 'busy' | 'missing' | 'denied' | 'apiOff' | 'server';
export class DriveError extends Error { constructor(public fault: DriveFault, public detail = '') { super(`Drive:${fault}${detail ? ` ${detail}` : ''}`); this.name = 'DriveError'; } }
export interface DriveFile { id: string; name: string; size?: string; md5Checksum?: string; modifiedTime?: string; createdTime?: string; trashed?: boolean; parents?: string[]; appProperties?: Record<string, string> }
export interface Account { id: string; email: string; limit: number | null; used: number }
export interface Upload { name: string; mime: string; bytes: Uint8Array; parent?: string; props?: Record<string, string>; /** replaces the content of this file */ id?: string }
/** Gives the current access key; `fresh` asks for a new one after Google refused the old one. */
export type Token = (fresh: boolean) => Promise<string>;
const API = 'https://www.googleapis.com', FIELDS = 'id,name,size,md5Checksum,modifiedTime,createdTime,trashed,parents,appProperties', SMALL = 4 * 1024 * 1024, CHUNK = 8 * 1024 * 1024;
export const FOLDER = 'application/vnd.google-apps.folder';
export const quote = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
export const byProp = (value: string) => `appProperties has { key='ss' and value=${quote(value)} } and trashed = false`;
export type Drive = ReturnType<typeof makeDrive>;

export function makeDrive(token: Token, net: typeof fetch = (...a) => fetch(...a), wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))) {
  const reason = async (r: Response): Promise<{ code: string; text: string }> => { try { const e = ((await r.json()) as { error?: { message?: string; status?: string; errors?: { reason?: string }[] } }).error; return { code: e?.errors?.[0]?.reason ?? e?.status ?? '', text: e?.message ?? '' }; } catch { return { code: '', text: '' }; } };
  /** Sends one request. Short faults are tried again with growing pauses; everything else becomes one of the named faults. */
  async function send(url: string, init: RequestInit = {}, okay: number[] = [], /** a part of a file must not simply be sent twice */ once = false): Promise<Response> {
    let fresh = false;
    for (let n = 0; ; n++) {
      const key = await token(fresh); let r: Response;
      try { r = await net(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${key}` } }); } catch { if (n < 1 && !once) { await wait(800); continue; } throw new DriveError('offline'); }
      if (r.ok || okay.includes(r.status)) return r;
      if (r.status === 401) { if (!fresh) { fresh = true; continue; } throw new DriveError('signin'); }
      const e = r.status === 404 ? { code: 'notFound', text: '' } : await reason(r);
      if (r.status === 404) throw new DriveError('missing');
      if (/storageQuotaExceeded/.test(e.code)) throw new DriveError('full');
      if (/accessNotConfigured|SERVICE_DISABLED/.test(e.code) || /has not been used in project|is disabled/.test(e.text)) throw new DriveError('apiOff');
      if (r.status === 429 || r.status >= 500 || /rateLimitExceeded|userRateLimitExceeded|backendError/i.test(e.code)) { if (n < 4) { await wait(Math.min(16000, 1000 * 2 ** n) + Math.random() * 400); continue; } throw new DriveError(r.status >= 500 ? 'server' : 'busy', e.code); }
      if (r.status === 403) throw new DriveError(/insufficientPermissions|insufficientScopes|PERMISSION_DENIED/i.test(e.code) && /scope/i.test(e.text) ? 'signin' : 'denied', e.code);
      throw new DriveError('server', `${r.status} ${e.code}`);
    }
  }
  const jsonOf = async <T,>(p: Promise<Response>) => (await (await p).json()) as T;
  const metaOf = (u: Upload) => ({ name: u.name, ...(u.props ? { appProperties: u.props } : {}), ...(u.id ? {} : { mimeType: u.mime, ...(u.parent ? { parents: [u.parent] } : {}) }) });
  const where = (u: Upload, type: string) => `${API}/upload/drive/v3/files${u.id ? `/${encodeURIComponent(u.id)}` : ''}?uploadType=${type}&fields=${FIELDS}`;
  /** Drive keeps the old content until the new one has arrived whole, so an upload that breaks off changes nothing. */
  async function upload(u: Upload): Promise<DriveFile> {
    const body = u.bytes as Uint8Array<ArrayBuffer>; let f: DriveFile;
    if (body.length <= SMALL) {
      const b = `ss${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
      f = await jsonOf<DriveFile>(send(where(u, 'multipart'), { method: u.id ? 'PATCH' : 'POST', headers: { 'Content-Type': `multipart/related; boundary=${b}` }, body: new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metaOf(u))}\r\n--${b}\r\nContent-Type: ${u.mime}\r\n\r\n`, body, `\r\n--${b}--`]) }));
    } else {
      const s = await send(where(u, 'resumable'), { method: u.id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': u.mime, 'X-Upload-Content-Length': String(body.length) }, body: JSON.stringify(metaOf(u)) }), to = s.headers.get('location');
      if (!to || new URL(to).origin !== API) throw new DriveError('server', 'no upload address');
      let at = 0, done: DriveFile | null = null, tries = 0;
      while (!done) {
        const end = Math.min(at + CHUNK, body.length); let r: Response | null = null, asked = false;
        try { r = await send(to, { method: 'PUT', headers: { 'Content-Type': u.mime, 'Content-Range': `bytes ${at}-${end - 1}/${body.length}` }, body: body.subarray(at, end) }, [308], true); } catch (e) { if (!(e instanceof DriveError) || e.fault !== 'offline' || ++tries > 3) throw e; }
        if (!r) { asked = true; await wait(1500 * tries); r = await send(to, { method: 'PUT', headers: { 'Content-Range': `bytes */${body.length}` } }, [308]); } // ask how much arrived
        if (r.status === 308) { const got = /bytes=0-(\d+)/.exec(r.headers.get('range') ?? ''); at = got ? Number(got[1]) + 1 : asked ? 0 : end; } else done = (await r.json()) as DriveFile;
      }
      f = done;
    }
    if (Number(f.size) !== body.length) throw new DriveError('server', 'size');
    return f;
  }
  return {
    async account(): Promise<Account> { const a = await jsonOf<{ user: { permissionId: string; emailAddress: string }; storageQuota?: { limit?: string; usage?: string } }>(send(`${API}/drive/v3/about?fields=user(permissionId,emailAddress),storageQuota(limit,usage)`)); return { id: a.user.permissionId, email: a.user.emailAddress, limit: a.storageQuota?.limit ? Number(a.storageQuota.limit) : null, used: Number(a.storageQuota?.usage ?? 0) }; },
    async list(q: string): Promise<DriveFile[]> { const out: DriveFile[] = []; let next = ''; do { const r = await jsonOf<{ files: DriveFile[]; nextPageToken?: string }>(send(`${API}/drive/v3/files?${new URLSearchParams({ q, spaces: 'drive', pageSize: '1000', fields: `nextPageToken,files(${FIELDS})`, ...(next ? { pageToken: next } : {}) })}`)); out.push(...r.files); next = r.nextPageToken ?? ''; } while (next); return out; },
    get: (id: string) => jsonOf<DriveFile>(send(`${API}/drive/v3/files/${encodeURIComponent(id)}?fields=${FIELDS}`)),
    folder: (name: string, props: Record<string, string>, description: string, parent?: string) => jsonOf<DriveFile>(send(`${API}/drive/v3/files?fields=${FIELDS}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, description, mimeType: FOLDER, appProperties: props, ...(parent ? { parents: [parent] } : {}) }) })),
    change: (id: string, d: Partial<DriveFile>) => jsonOf<DriveFile>(send(`${API}/drive/v3/files/${encodeURIComponent(id)}?fields=${FIELDS}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) })),
    upload,
    async download(id: string): Promise<Uint8Array> { for (let n = 0; ; n++) { const r = await send(`${API}/drive/v3/files/${encodeURIComponent(id)}?alt=media`); try { return new Uint8Array(await r.arrayBuffer()); } catch { if (n) throw new DriveError('offline'); } } },
  };
}
/** The access key lives in this page's memory only and is fetched again when it runs out. */
export function serverToken(net: typeof fetch = (...a) => fetch(...a)): Token {
  let key = '', until = 0, asking: Promise<string> | null = null;
  return (fresh) => {
    if (!fresh && key && Date.now() < until) return Promise.resolve(key);
    return (asking ??= (async () => {
      let r: Response; try { r = await net('/api/google/token', { method: 'POST', headers: { 'X-Site-Sathi': '1' } }); } catch { throw new DriveError('offline'); }
      const b = (await r.json().catch(() => ({}))) as { token?: string; seconds?: number };
      if (r.ok && b.token) { key = b.token; until = Date.now() + ((b.seconds ?? 3600) - 90) * 1000; return key; }
      key = ''; throw new DriveError(r.status === 401 ? 'signin' : r.status === 503 || r.status === 404 ? 'setup' : 'server', String(r.status));
    })().finally(() => { asking = null; }));
  };
}
