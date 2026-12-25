/**
 * Trial days and the licence key of this browser. Kept apart from the records on purpose: a backup never carries a key,
 * restoring one never changes the trial, and nothing in this file can touch a record.
 */
import { checkKey, machineCodeFrom, type KeyState } from './vendor/license.mjs';
import { LICENCE, type LicenceConfig } from './config';
import { daysBetween, localDate } from '../core/text';

export type KeyProblem = 'format' | 'prefix' | 'signature' | 'wrong_machine' | 'wrong_domain' | 'expired' | 'clock' | 'cannotCheck';
export interface LicenceState {
  /** off: not set up, the app is simply open. */
  mode: 'off' | 'trial' | 'key' | 'ended'; locked: boolean; device: string; contact: string;
  /** Days left with today counted. null: no end. */
  left: number | null; expires: string; customer: string;
  /** Why the saved key does not count. */
  problem: KeyProblem | null;
}
export interface Saved { v: 1; n: number; id: string; start: string; seen: string; used: Record<string, number>; key: string; ok: boolean; /** codes the joined devices had before: a key made for one of them is good too */ alts?: string[] }
/** What the devices of one Drive account share: one device code, one first day, one key. */
export interface SharedLicence { id: string; start: string; used: Record<string, number>; key: string; alts?: string[] }
export interface LicenceStore { read(): Promise<Saved[]>; write(s: Saved): Promise<void> }

const NAME = 'sitesathi-licence';
const idb = <T,>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) => new Promise<T>((ok, no) => {
  const timer = setTimeout(() => no(new Error('timeout')), 3000), o = indexedDB.open(NAME, 1); o.onupgradeneeded = () => { o.result.createObjectStore('s'); }; o.onerror = () => no(o.error);
  o.onsuccess = () => { const d = o.result; const t = d.transaction('s', mode), r = f(t.objectStore('s')); t.oncomplete = () => { clearTimeout(timer); d.close(); ok(r.result); }; t.onerror = t.onabort = () => { clearTimeout(timer); d.close(); no(t.error); }; };
});
const sound = (x: unknown): x is Saved => { const s = x as Saved; return !!s && s.v === 1 && /^[0-9a-f]{32}$/.test(s.id) && /^\d{4}-\d\d-\d\d$/.test(s.start) && typeof s.used === 'object' && typeof s.key === 'string'; };
/** Two copies, so that losing one of them does not cost the customer the device code and with it the key. */
export const browserStore: LicenceStore = {
  async read() { const l: unknown[] = []; try { l.push(JSON.parse(localStorage.getItem(NAME) ?? 'null')); } catch { /* the other copy */ } try { l.push(await idb('readonly', (s) => s.get('s'))); } catch { /* the other copy */ } return l.filter(sound); },
  async write(s) { try { localStorage.setItem(NAME, JSON.stringify(s)); } catch { /* the other copy */ } try { await idb('readwrite', (o) => o.put(s, 's')); } catch { /* the other copy */ } },
};
export const configured = (c: LicenceConfig) => /^[A-Z0-9]+$/.test(c.prefix) && /^[0-9a-fA-F]{64}$/.test(c.publicKey);
/** Keys travel through chat apps, which add spaces, line breaks, hidden marks and long dashes. */
export const tidyKey = (s: string) => s.replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\s]/g, '').replace(/[\u2010-\u2015\u2212]/g, '-').toUpperCase();
const OFF: LicenceState = { mode: 'off', locked: false, device: '', contact: '', left: null, expires: '', customer: '', problem: null };
const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, '0')).join('');

export function makeLicence(cfg: LicenceConfig, store: LicenceStore, now: () => Date = () => new Date(), check: typeof checkKey = checkKey) {
  let state = OFF; const subs = new Set<() => void>(); let line: Promise<unknown> = Promise.resolve();
  const serial = <T,>(f: () => Promise<T>): Promise<T> => { const p = line.then(f, f); line = p.catch(() => {}); return p; };
  const today = () => { const d = localDate(now()); return d < cfg.since ? cfg.since : d; };
  const load = async (): Promise<Saved> => {
    const l = (await store.read()).sort((a, b) => b.n - a.n), s = l[0], day = today();
    if (!s) return { v: 1, n: 0, id: newId(), start: day, seen: '', used: {}, key: '', ok: false };
    return { ...s, start: l.reduce((m, x) => (x.start < m ? x.start : m), s.start), used: { ...s.used } };
  };
  /** Days are counted by the calendar and by days of use, whichever is more. Turning the clock back therefore gains nothing lasting, and a clock that was wrong for a while does no lasting harm. */
  const judge = async (s: Saved, key: string, device: string): Promise<{ r: KeyState | null; problem: KeyProblem | null }> => {
    let r: KeyState; try { r = await check(key, { prefix: cfg.prefix, publicKey: cfg.publicKey, machineCode: device, today: today() }); } catch { return { r: null, problem: 'cannotCheck' }; }
    if (!r.valid) return { r, problem: r.reason as KeyProblem }; const l = r.licence!;
    if (l.expires_on && (s.used[l.licence_id] ?? 0) > daysBetween(l.issued_on, l.expires_on) + 2) return { r, problem: 'expired' }; return { r, problem: null };
  };
  const settle = async (s: Saved, first = false) => {
    const day = today(), device = await machineCodeFrom(cfg.prefix, 'browser', s.id), base = { device, contact: cfg.contact, customer: '', expires: '' }; const fresh = s.seen !== day; let dirty = first || fresh || s.n === 0; s.seen = day;
    if (fresh) s.used.trial = Math.min((s.used.trial ?? 0) + 1, 9999);
    let problem: KeyProblem | null = null, l: KeyState['licence'] = null;
    if (s.key) {
      const j = await judge(s, s.key, device); problem = j.problem; l = j.r?.licence ?? null; if (fresh && l) s.used[l.licence_id] = (s.used[l.licence_id] ?? 0) + 1;
      if (problem === 'cannotCheck' && s.ok) problem = null; // it was accepted here before: a browser fault must not shut a customer out
      if (!problem && !s.ok) { s.ok = true; dirty = true; }
    }
    if (dirty) { s.n++; await store.write(s); }
    const gone = Math.max(daysBetween(s.start, day), (s.used.trial ?? 1) - 1, 0), left = cfg.trialDays - gone;
    const about = { ...base, expires: l?.expires_on ?? '', customer: l?.customer ?? '', problem };
    if (s.key && !problem) state = { ...about, mode: 'key', locked: false, left: l?.expires_on ? daysBetween(day, l.expires_on) + 1 : null };
    else if (left > 0) state = { ...about, mode: 'trial', locked: false, left };
    else state = { ...about, mode: 'ended', locked: cfg.afterTrial === 'lock', left: 0 };
    for (const f of subs) f();
  };
  const good = (x: unknown): x is SharedLicence => { const s = x as SharedLicence; return !!s && /^[0-9a-f]{32}$/.test(s.id) && /^\d{4}-\d\d-\d\d$/.test(s.start) && !!s.used && typeof s.used === 'object' && typeof s.key === 'string'; };
  return {
    /** For the other device of the same Drive account. */
    share: (): Promise<SharedLicence | null> => serial(async () => { if (!configured(cfg)) return null; const s = await load(); return { id: s.id, start: s.start, used: s.used, key: s.key, ...(s.alts?.length ? { alts: s.alts } : {}) }; }),
    /**
     * Joins the licences of the devices of one account, so that they have one device code and one key opens all of them. The code of a device whose key is good is kept,
     * otherwise that of the device that started first. The first day is the earliest of all: adding a device never starts the free days again.
     */
    combine: (list: unknown[]) => serial(async () => {
      if (!configured(cfg)) return; const others = list.filter(good); if (!others.length) return; const own = await load(), all: SharedLicence[] = [own, ...others];
      const rated = await Promise.all(all.map(async (x) => { const j = x.key ? await judge({ ...own, ...x, ok: false }, x.key, await machineCodeFrom(cfg.prefix, 'browser', x.id)) : null; return { x, ends: j && !j.problem ? (j.r?.licence?.expires_on || '9999') : '' }; }));
      const w = rated.sort((a, b) => (a.ends !== b.ends ? (a.ends > b.ends ? -1 : 1) : a.x.start !== b.x.start ? (a.x.start < b.x.start ? -1 : 1) : a.x.id < b.x.id ? -1 : 1))[0]!;
      const used: Record<string, number> = {}; for (const x of all) for (const [k, v] of Object.entries(x.used)) if (Number.isSafeInteger(v) && v > 0) used[k] = Math.max(used[k] ?? 0, Math.min(v, 9999));
      const start = all.reduce((m, x) => (x.start < m ? x.start : m), own.start), key = w.x.key || (w.x.id === own.id ? own.key : '');
      const alts = [...new Set(all.flatMap((x) => [x.id, ...(Array.isArray(x.alts) ? x.alts : [])]))].filter((x) => x !== w.x.id && /^[0-9a-f]{32}$/.test(x)).sort().slice(0, 12);
      const changed = JSON.stringify(alts) !== JSON.stringify(own.alts ?? []) || w.x.id !== own.id || start !== own.start || key !== own.key || JSON.stringify(Object.entries(used).sort()) !== JSON.stringify(Object.entries(own.used).sort());
      if (changed) await settle({ ...own, id: w.x.id, start, used, key, alts, ok: w.x.id === own.id && key === own.key ? own.ok : false }, true);
    }),
    get: () => state, subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; },
    /** Reads the saved state again and counts the day. Never throws: a fault here must not keep anyone from their records. */
    refresh: () => serial(async () => { if (!configured(cfg)) return; try { await settle(await load()); } catch { /* the last known state stays */ } }),
    /** Keeps a key only when it is good. A key that is refused changes nothing. */
    enter: (text: string) => serial(async (): Promise<{ problem: KeyProblem | null; expires: string }> => {
      const s = await load(), key = tidyKey(text); if (!key) return { problem: 'format', expires: '' }; let j = await judge(s, key, await machineCodeFrom(cfg.prefix, 'browser', s.id));
      if (j.problem === 'wrong_machine') for (const id of s.alts ?? []) { const k = await judge(s, key, await machineCodeFrom(cfg.prefix, 'browser', id)); if (k.problem !== 'wrong_machine') { j = k; if (!k.problem) { s.alts = [s.id, ...s.alts!.filter((x) => x !== id)]; s.id = id; } break; } }
      if (j.problem) return { problem: j.problem, expires: j.r?.licence?.expires_on ?? '' };
      s.key = key; s.ok = true; const id = j.r!.licence!.licence_id; s.used[id] ??= 1; await settle(s, true); return { problem: null, expires: j.r!.licence!.expires_on };
    }),
  };
}
export type LicenceService = ReturnType<typeof makeLicence>;
let live = makeLicence(LICENCE, browserStore);
export const licence = { get: () => live.get(), subscribe: (f: () => void) => live.subscribe(f), refresh: () => live.refresh(), enter: (k: string) => live.enter(k), share: () => live.share(), combine: (l: unknown[]) => live.combine(l), /** Tests put their own product and clock here. */ use: (s: LicenceService) => { live = s; } };
