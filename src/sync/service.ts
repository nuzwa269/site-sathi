/**
 * Keeps this device and the person's Google Drive alike.
 *
 * In Drive there is one folder with one file per device (its records) and every photo or file once, named by its content. A device writes only its own file, so two
 * devices can never overwrite each other. One round: read the other files, join them with what is here, write the own file, then send and fetch photos.
 * Everything can stop at any point and simply continues next time: nothing here is removed because Drive has less.
 */
import type { Client } from '../storage/client';
import type { DriveLink, SyncReport } from '../storage/engine';
import type { AssetRow } from '../storage/driver';
import { inspect } from '../media/scan';
import { sha256 } from '../core/hash';
import { type Account, byProp, type Drive, DriveError, type DriveFault, type DriveFile } from './drive';
import { type DeviceKind, PackError, type PackExtra } from './pack';

export type Problem = DriveFault | 'account' | 'binned' | 'gone' | 'newer' | 'store';
export interface Device { id: string; dev: string; kind: DeviceKind; name: string; saved: string; me: boolean; damaged: boolean }
export interface SyncView {
  /** off: not connected. ask: both sides hold data, the person must agree to join them. */
  phase: 'off' | 'ask' | 'working' | 'idle' | 'offline' | 'problem'; problem: Problem | null;
  /** last time everything here was in Drive */ savedAt: string | null; /** the last change of this device that is in Drive, and this device's name in the records */ pushed: number; dev: string;
  email: string; up: { done: number; total: number } | null; down: { done: number; total: number } | null; /** photos that are not in Drive yet, and photos known from the other device that are not here yet */ toSend: number; toFetch: number;
  devices: Device[]; /** for `ask` and `account` */ there: { projects: number; records: number } | null; other: string; free: number | null; joined: boolean;
}
const START: SyncView = { phase: 'off', problem: null, savedAt: null, pushed: 0, dev: '', email: '', up: null, down: null, toSend: 0, toFetch: 0, devices: [], there: null, other: '', free: null, joined: false };
export interface SyncDeps {
  client: Client; drive: Drive; kind: DeviceKind; name: string; now?: () => Date; online?: () => boolean;
  licence?: { share(): Promise<unknown>; combine(l: unknown[]): Promise<void> }; projects?: () => number;
  /** Runs `fn` only when no other window of the app is doing the same. */ alone?: <T>(fn: () => Promise<T>) => Promise<T | undefined>; onReport?: (r: SyncReport) => void;
}
const NAME = 'Site Sathi', ABOUT = 'Site Sathi app data. Do not rename, change or delete these files: the app reads them on your phone and computer.';
const DAY = 86400000, mark = (f: DriveFile) => `${f.md5Checksum ?? ''}|${f.size ?? ''}`;
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
class Stop extends Error { constructor(public problem: Problem) { super(problem); } }

export function makeSync(o: SyncDeps) {
  const { client, drive } = o, now = () => (o.now?.() ?? new Date()), online = o.online ?? (() => typeof navigator === 'undefined' || navigator.onLine !== false);
  let view = START, running: Promise<void> | null = null, again = false, askedJoin = false, listing = true, closed = false; const subs = new Set<() => void>();
  const set = (p: Partial<SyncView>) => { view = { ...view, ...p }; for (const f of subs) f(); };
  const facts = (l: DriveLink) => ({ savedAt: l.savedAt ?? null, pushed: l.pushed, email: l.email ?? '', joined: l.joined });
  async function load() { const s = await client.syncState(); set({ dev: s.dev, ...facts(s.drive), ...(s.drive.on ? (view.phase === 'off' ? { phase: 'idle' as const } : {}) : { phase: 'off' as const, problem: null }) }); return s; }

  async function round() {
    const st = await client.syncState(); let l = st.drive; set({ dev: st.dev, ...facts(l) }); if (!l.on) { set({ phase: 'off' }); return; }
    const save = async (p: Partial<DriveLink>) => { l = await client.syncNote(p); set(facts(l)); };
    /* whose Drive */
    const who: Account = await drive.account(); set({ free: who.limit == null ? null : who.limit - who.used });
    if (l.account && l.account !== who.id) { set({ other: who.email }); throw new Stop('account'); }
    if (!l.account || l.email !== who.email) await save({ account: who.id, email: who.email });
    /* the folder. Files are found by their mark, not by their place, so moving or renaming the folder harms nothing. */
    let files = await drive.list(byProp('device')); const parent = await folder(l, save, files);
    /* the other devices */
    const own = files.find((f) => f.appProperties?.dev === st.dev), mine = new Set([st.dev, ...l.olds]), others = files.filter((f) => f.appProperties?.dev && f.appProperties.dev !== st.dev);
    const devices = (damaged = new Set<string>()): Device[] => files.filter((f) => !l.olds.includes(f.appProperties?.dev ?? '')).map((f) => ({ id: f.id, dev: f.appProperties?.dev ?? '', kind: (f.appProperties?.kind === 'phone' ? 'phone' : 'computer') as DeviceKind, name: f.appProperties?.name ?? '', saved: f.modifiedTime ?? '', me: f.appProperties?.dev === st.dev, damaged: damaged.has(f.id) }));
    set({ devices: devices() });
    if (!l.joined && !askedJoin && others.length && st.content > 0) {
      const newest = others.slice().sort((a, b) => ((a.modifiedTime ?? '') < (b.modifiedTime ?? '') ? 1 : -1))[0]!; set({ phase: 'ask', there: { projects: Number(newest.appProperties?.projects ?? 0), records: Number(newest.appProperties?.records ?? 0) } }); return;
    }
    const damaged = new Set<string>(), licences: unknown[] = []; let newer = false;
    for (const f of others) {
      if (l.joined && l.seen[f.id] === mark(f)) continue;
      try { const r = await client.syncMerge(await drive.download(f.id), !l.joined); if (r.extra?.licence) licences.push(r.extra.licence); o.onReport?.(r); if (l.joined) await save({ seen: { ...l.seen, [f.id]: mark(f) } }); }
      catch (e) { if (e instanceof PackError) { if (e.code === 'newer') newer = true; else damaged.add(f.id); } else if (!(e instanceof DriveError && e.fault === 'missing')) throw e; }
    }
    if (damaged.size) set({ devices: devices(damaged) });
    if (licences.length) await o.licence?.combine(licences);
    if (newer) throw new Stop('newer'); // this version cannot read the other device's records, so it must not answer them either
    if (!l.joined) { await save({ joined: true, seen: Object.fromEntries(others.filter((f) => !damaged.has(f.id)).map((f) => [f.id, mark(f)])) }); askedJoin = false; }
    /* this device's own file: the records go first, because they are small and matter most */
    const lic = await o.licence?.share(), licText = JSON.stringify(lic ?? null), cur = await client.syncState();
    if (!own || cur.seq > l.pushed || l.licence !== licText || l.fileMark !== mark(own)) {
      const extra: PackExtra = { kind: o.kind, name: o.name, ...(lic ? { licence: lic } : {}) }, p = await client.syncPack(extra);
      const props = { ss: 'device', dev: p.dev, kind: o.kind, name: o.name.slice(0, 40), records: String(p.records), projects: String(o.projects?.() ?? 0) };
      const f = await drive.upload({ id: own?.id, name: `${o.kind === 'phone' ? 'phone' : 'computer'}-${p.dev}.sitesathi`, mime: 'application/octet-stream', bytes: p.bytes, parent, props });
      await save({ pushed: p.seq, file: f.id, fileMark: mark(f), licence: licText }); files = [...files.filter((x) => x.id !== f.id), f]; set({ devices: devices(damaged) });
    }
    /* photos and files */
    const clean = await photos(parent, save, () => l);
    /* what is no longer needed. Drive keeps it in its bin for 30 days. */
    for (const f of others) if (mine.has(f.appProperties!.dev!) && !damaged.has(f.id)) { await drive.change(f.id, { trashed: true }); files = files.filter((x) => x.id !== f.id); }
    set({ devices: devices(damaged) });
    if (clean && !damaged.size) await tidy(others.filter((f) => !mine.has(f.appProperties!.dev!)), () => l, save);
    await save({ savedAt: now().toISOString(), listedAt: listing ? now().toISOString() : l.listedAt }); listing = false;
  }

  async function folder(l: DriveLink, save: (p: Partial<DriveLink>) => Promise<void>, files: DriveFile[]): Promise<string> {
    if (l.folder) {
      let f: DriveFile | null = null; try { f = await drive.get(l.folder); } catch (e) { if (!(e instanceof DriveError && e.fault === 'missing')) throw e; }
      if (f && !f.trashed) return f.id;
      if (l.joined && !files.length) throw new Stop(f ? 'binned' : 'gone');
    }
    const roots = (await drive.list(byProp('root'))).sort((a, b) => (`${a.createdTime}|${a.id}` < `${b.createdTime}|${b.id}` ? -1 : 1));
    const f = roots[0] ?? (await drive.folder(NAME, { ss: 'root' }, ABOUT)); await save({ folder: f.id }); return f.id;
  }

  async function photos(parent: string, save: (p: Partial<DriveLink>) => Promise<void>, link: () => DriveLink): Promise<boolean> {
    if (!link().listedAt || now().getTime() - Date.parse(link().listedAt!) > DAY) listing = true;
    let sizes: Map<string, number> | null = null;
    const relist = async () => { const all = await drive.list(byProp('file')), m: Record<string, string> = {}; sizes = new Map(); for (const f of all) { const d = `sha_${f.appProperties?.sha ?? ''}`; m[d] = f.id; sizes.set(d, Number(f.size)); } await save({ blobs: m }); };
    if (listing) await relist();
    let a = await client.syncAssets();
    const need = () => a.have.filter((x) => !link().blobs[x.digest] || (sizes?.has(x.digest) && sizes.get(x.digest) !== x.size)); let send = need(); set({ toSend: send.length, toFetch: a.missing.length });
    if (send.length) {
      set({ up: { done: 0, total: send.length } }); const ids: Record<string, string> = {}; let n = 0;
      const keep = async () => { const m = { ...ids }; for (const k of Object.keys(m)) delete ids[k]; if (Object.keys(m).length) await save({ blobs: { ...link().blobs, ...m } }); };
      try {
        await pool(send, 3, async (x) => {
          const row = await client.getAsset(x.digest); if (!row) return; const old = sizes && sizes.get(x.digest) !== undefined ? link().blobs[x.digest] : undefined;
          const f = await drive.upload({ id: old, name: `${x.digest.slice(4)}${EXT[x.mime] ? `.${EXT[x.mime]}` : ''}`, mime: x.mime, bytes: row.bytes, parent, props: { ss: 'file', sha: x.digest.slice(4) } });
          ids[x.digest] = f.id; set({ up: { done: ++n, total: send.length }, toSend: send.length - n }); if (n % 10 === 0) await keep();
        });
      } finally { await keep(); set({ up: null }); }
      send = [];
    }
    let bad = 0;
    if (a.missing.length) {
      if (!listing && a.missing.some((d) => !link().blobs[d])) await relist();
      const get = a.missing.filter((d) => link().blobs[d]); let n = 0; if (get.length) set({ down: { done: 0, total: get.length } });
      try {
        await pool(get, 3, async (d) => {
          let b: Uint8Array; try { b = await drive.download(link().blobs[d]!); } catch (e) { if (e instanceof DriveError && e.fault === 'missing') { listing = true; bad++; return; } throw e; }
          const i = inspect(b); if (!i.ok || `sha_${await sha256(b)}` !== d) { bad++; return; } // not the photo it claims to be: the other device still has the right one
          const row: AssetRow = { digest: d, mime: i.mime, bytes: b }; await client.commit({ puts: [], assets: [row] }, `photo${d.slice(4, 30)}${now().getTime().toString(36)}`); set({ down: { done: ++n, total: get.length } });
        });
      } finally { set({ down: null }); }
      a = await client.syncAssets();
    }
    set({ toSend: 0, toFetch: a.missing.length }); return !bad && !a.missing.length;
  }

  /** Photos whose records were deleted for good on every device go to Drive's bin after a week. */
  async function tidy(rest: DriveFile[], link: () => DriveLink, save: (p: Partial<DriveLink>) => Promise<void>) {
    if (!listing || rest.some((f) => link().seen[f.id] !== mark(f))) return; const used = new Set((await client.syncAssets()).have.map((a) => a.digest)); const old = now().getTime() - 7 * DAY, blobs = { ...link().blobs }; let n = 0;
    for (const f of await drive.list(byProp('file'))) { const d = `sha_${f.appProperties?.sha ?? ''}`; if (used.has(d) || !f.createdTime || Date.parse(f.createdTime) > old) continue; await drive.change(f.id, { trashed: true }); if (blobs[d] === f.id) delete blobs[d]; n++; }
    if (n) await save({ blobs });
  }

  function fault(e: unknown): Partial<SyncView> {
    if (e instanceof Stop) return { phase: 'problem', problem: e.problem };
    if (e instanceof DriveError) return e.fault === 'offline' ? { phase: 'offline', problem: null } : { phase: 'problem', problem: e.fault };
    if (e instanceof Error && /noSpace|quota/i.test(`${e.name} ${e.message} ${(e as { code?: string }).code ?? ''}`)) return { phase: 'problem', problem: 'store' };
    return { phase: 'problem', problem: 'server' };
  }
  /** One round now. Calls during a round lead to one more round after it. */
  function run(): Promise<void> {
    if (closed || (view.phase === 'ask' && !askedJoin)) return Promise.resolve(); if (running) { again = true; return running; }
    return (running = (async () => {
      do {
        again = false; const st = await load().catch(() => null); if (!st?.drive.on) return; if (!online()) { set({ phase: 'offline', problem: null }); return; }
        const was = view.phase; set({ phase: 'working', problem: null, there: null });
        try { const did = await (o.alone ?? ((f) => f()))(async () => { await round(); return true; }); if (!did) { set({ phase: was === 'working' ? 'idle' : was }); return; } if ((view.phase as string) === 'working') set({ phase: 'idle' }); } catch (e) { set({ up: null, down: null, ...fault(e) }); return; }
      } while (again);
    })().finally(() => { running = null; }));
  }
  const note = async (p: Partial<DriveLink>) => { await running?.catch(() => {}); await client.syncNote(p); await load(); };
  return {
    get: () => view, subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; }, load, run,
    /** Looks at every file in Drive again, for example after something was deleted there by hand. */
    check: () => { listing = true; return run(); },
    /** The person has come back from Google's sign-in. */
    async connect() { await note({ on: true }); listing = true; await run(); },
    /** The person agreed to join the records here with those in Drive. */
    async join() { askedJoin = true; await run(); },
    /** Stops the exchange on this device. The records stay on both sides. */
    async disconnect() { await note({ on: false, joined: false, account: undefined, email: undefined, folder: undefined, file: undefined, fileMark: undefined, pushed: 0, seen: {}, blobs: {}, listedAt: undefined, savedAt: undefined, licence: undefined }); set({ ...START, dev: view.dev }); },
    /** A new home in Drive: after the old one is gone, or in another account. Everything on this device is sent again. */
    async startOver() { askedJoin = false; await note({ joined: false, account: undefined, email: undefined, folder: undefined, file: undefined, fileMark: undefined, pushed: 0, seen: {}, blobs: {}, listedAt: undefined, savedAt: undefined }); listing = true; await run(); },
    /** Takes the folder out of Drive's bin. */
    async unbin() { const l = (await client.syncState()).drive; if (l.folder) await drive.change(l.folder, { trashed: false }).catch((e: unknown) => { set(fault(e)); }); listing = true; await run(); },
    /** Removes the file of a phone or computer that is no longer used. Its records are already here. */
    async forget(id: string) { await running?.catch(() => {}); try { await drive.change(id, { trashed: true }); } catch (e) { if (!(e instanceof DriveError && e.fault === 'missing')) { set(fault(e)); return; } } set({ devices: view.devices.filter((d) => d.id !== id) }); await run(); },
    close: () => { closed = true; },
  };
}
export type SyncService = ReturnType<typeof makeSync>;
async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) { const q = items.slice(); let failed: unknown = null; await Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => { while (q.length && !failed) { try { await fn(q.shift()!); } catch (e) { failed ??= e; } } })); if (failed) throw failed; }
