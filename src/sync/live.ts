/** The one exchange with Drive of this page: when it runs, and what it is called on this device. */
import type { Repo } from '../domain/repo';
import { licence } from '../licence/licence';
import { makeDrive, serverToken } from './drive';
import { makeSync, type SyncService, type SyncView } from './service';
import type { DeviceKind } from './pack';

/** How the return from Google's page ended. */
export type Return = 'ok' | 'denied' | 'scope' | 'expired' | 'failed' | 'setup';
const NONE: SyncView = { phase: 'off', problem: null, savedAt: null, pushed: 0, dev: '', email: '', up: null, down: null, toSend: 0, toFetch: 0, devices: [], there: null, other: '', free: null, joined: false };
let service: SyncService | null = null, off: () => void = () => {}, came: Return | null = null; const subs = new Set<() => void>(), tell = () => { for (const f of subs) f(); };
const REST = 120000, SOON = 6000;

export function thisDevice(ua = typeof navigator === 'undefined' ? '' : navigator.userAgent, touch = typeof navigator === 'undefined' ? 0 : navigator.maxTouchPoints): { kind: DeviceKind; name: string } {
  const pad = /iPad/.test(ua) || (/Macintosh/.test(ua) && touch > 1), phone = pad || /Android|iPhone|iPod|Mobile/.test(ua);
  const name = pad ? 'iPad' : /iPhone|iPod/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'ChromeOS' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  return { kind: phone ? 'phone' : 'computer', name };
}
/** Changes made on this device that are not in Drive yet. Earlier versions kept beside a record are not counted: the person made one change. */
export function waiting(repo: Repo, v: SyncView): number { if (!v.dev) return 0; let n = 0; for (const r of repo.rows.values()) if (r.type !== 'history' && r.type !== 'clash' && (r.v?.[v.dev] ?? 0) > v.pushed) n++; return n; }

export const sync = {
  get: (): SyncView => service?.get() ?? NONE, returned: () => came, subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; },
  /** Tests put their own service here. */
  use(s: SyncService | null) { off(); service = s; off = s?.subscribe(tell) ?? (() => {}); tell(); },
  signIn: () => { location.assign('/api/google/login'); },
  signOut: async () => { await service?.disconnect(); try { await fetch('/api/google/logout', { method: 'POST', headers: { 'X-Site-Sathi': '1' } }); } catch { /* the cookie stays until the next sign-out; without the connection above nothing uses it */ } },
  run: () => service?.run() ?? Promise.resolve(), check: () => service?.check() ?? Promise.resolve(), join: () => service?.join() ?? Promise.resolve(), startOver: () => service?.startOver() ?? Promise.resolve(), unbin: () => service?.unbin() ?? Promise.resolve(), forget: (id: string) => service?.forget(id) ?? Promise.resolve(),
  /** Starts with the page. Waits for nothing: the app is usable at once, with or without a connection. */
  start(repo: Repo) {
    const me = thisDevice(), locks = navigator.locks;
    this.use(makeSync({ client: repo.client, drive: makeDrive(serverToken()), ...me, licence, projects: () => repo.list('project').length, alone: locks ? (fn) => locks.request('sitesathi-sync', { ifAvailable: true }, (l) => (l ? fn() : undefined)) as Promise<never> : undefined }));
    const s = service!; const q = new URLSearchParams(location.search);
    if (location.pathname === '/app/drive' && q.has('g')) { came = q.get('g') as Return; history.replaceState(history.state, '', '/app/drive'); }
    let t: ReturnType<typeof setTimeout> | undefined; const soon = (ms = SOON) => { clearTimeout(t); t = setTimeout(() => void s.run(), ms); };
    void (came === 'ok' ? s.connect() : s.run()).finally(tell);
    repo.subscribe(() => { if (s.get().phase !== 'off' && s.get().phase !== 'working' && waiting(repo, s.get()) > 0) soon(); });
    repo.client.subscribe((e) => { if (e.t === 'reset') soon(500); });
    let mode = licence.get().mode + licence.get().device; licence.subscribe(() => { const m = licence.get().mode + licence.get().device; if (m !== mode) { mode = m; soon(); } });
    addEventListener('online', () => soon(300)); addEventListener('offline', () => void s.run());
    document.addEventListener('visibilitychange', () => { if (s.get().phase !== 'off') void s.run(); });
    setInterval(() => { if (document.visibilityState === 'visible') void s.run(); }, REST);
  },
};
