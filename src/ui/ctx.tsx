import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Repo } from '../domain/repo';
import type { Codec } from './codec';
import { tr, type Vars } from '../i18n';
import { errorKey } from '../i18n/errors';
import type { Lang, Row } from '../core/schema';
import type { Target } from '../domain/ops';
import type { Fonts } from '../docs/pdf';
import { ConflictError } from '../storage/driver';

/* ---------- unsaved work ---------- */
const dirty = new Set<string>(), dirtySubs = new Set<() => void>();
export const drafts = { has: () => dirty.size > 0, set(k: string, on: boolean) { if (on === dirty.has(k)) return; if (on) dirty.add(k); else dirty.delete(k); for (const f of dirtySubs) f(); }, subscribe: (f: () => void) => { dirtySubs.add(f); return () => { dirtySubs.delete(f); }; } };
const mem = new Map<string, unknown>();
const ss = { get(k: string): unknown { try { const v = sessionStorage.getItem(k); return v ? JSON.parse(v) : undefined; } catch { return undefined; } }, set(k: string, v: unknown) { try { if (v === undefined) sessionStorage.removeItem(k); else sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* the copy in memory remains */ } } };
/** Form text that outlives navigation, a language switch and a reload of this tab. Files are never put here. */
export function useDraft<T>(key: string, init: T): [T, (v: T | ((o: T) => T)) => void, () => void, boolean] {
  const [first] = useState(init); const k = `ss:${key}`; const [v, set] = useState<T>(() => (mem.get(k) ?? ss.get(k) ?? first) as T); const changed = JSON.stringify(v) !== JSON.stringify(first); const gone = useRef(false);
  useEffect(() => { if (gone.current) return; drafts.set(k, changed); if (changed) { mem.set(k, v); ss.set(k, v); } else { mem.delete(k); ss.set(k, undefined); } }, [v, changed, k]);
  useEffect(() => () => { drafts.set(k, false); }, [k]);
  return [v, set, useCallback(() => { gone.current = true; mem.delete(k); ss.set(k, undefined); drafts.set(k, false); }, [k]), changed];
}
/* ---------- routing: plain paths under /app, ids only ---------- */
export interface Route { path: string; parts: string[]; query: URLSearchParams }
const parse = (): Route => { const p = location.pathname.replace(/^\/app\/?/, '').replace(/^\/|\/$/g, ''); return { path: p, parts: p ? p.split('/') : ['home'], query: new URLSearchParams(location.search) }; };
const routeSubs = new Set<() => void>(); let route: Route | null = null;
if (typeof window !== 'undefined') addEventListener('popstate', () => { route = parse(); for (const f of routeSubs) f(); });
export const getRoute = () => (route ??= parse());
export function go(path: string, replace = false) { history[replace ? 'replaceState' : 'pushState']({}, '', `/app/${path}`); route = parse(); for (const f of routeSubs) f(); }
export const resetRoute = () => { route = null; };
export const useRoute = () => useSyncExternalStore((f) => { routeSubs.add(f); return () => { routeSubs.delete(f); }; }, getRoute);

export interface Toast { id: number; text: string; undo?: () => Promise<void>; bad?: boolean }
export interface Ask { title: string; body?: ReactNode; yes: string; bad?: boolean }
export interface App {
  repo: Repo; codec: Codec; fonts: () => Promise<Fonts>; lang: Lang; t: (k: string, v?: Vars) => string; toast(text: string, undo?: () => Promise<void>): void; fail(e: unknown): void; ask(a: Ask): Promise<boolean>;
  /** Runs a change and reports its real outcome. Returns undefined when it failed. */
  run<T>(fn: () => Promise<T>, ok?: string): Promise<T | undefined>; add: { target: Target | null; open(t?: Target, mode?: string): void; close(): void; mode?: string }; wide: boolean; selected: string | null; select(id: string | null): void;
  save(blob: Blob, name: string): Promise<boolean>;
}
const Ctx = createContext<App | null>(null);
export const useApp = () => { const a = useContext(Ctx); if (!a) throw new Error('no app'); useSyncExternalStore(a.repo.subscribe, a.repo.getVersion); return a; };
export type AppProps = { repo: Repo; codec: Codec; fonts: () => Promise<Fonts>; children: ReactNode; saver?: (b: Blob, n: string) => Promise<boolean> };
export const isWide = () => typeof matchMedia !== 'undefined' && matchMedia('(min-width: 1000px)').matches;
export function AppProvider({ repo, codec, fonts, children, saver, onToasts, onAsk }: AppProps & { onToasts: (f: (o: Toast[]) => Toast[]) => void; onAsk: (a: (Ask & { done: (v: boolean) => void }) | null) => void }) {
  useSyncExternalStore(repo.subscribe, repo.getVersion); const lang = repo.settings.lang; const n = useRef(0); const [add, setAdd] = useState<{ target: Target | null; mode?: string }>({ target: null }); const [wide, setWide] = useState(isWide); const [selected, select] = useState<string | null>(null);
  useEffect(() => { if (typeof matchMedia === 'undefined') return; const m = matchMedia('(min-width: 1000px)'); const f = () => setWide(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
  const v = useMemo<App>(() => {
    const t = (k: string, x?: Vars) => tr(lang, k, x);
    const toast = (text: string, undo?: () => Promise<void>, bad = false) => { const id = ++n.current; onToasts((o) => [...o.slice(-2), { id, text, undo, bad }]); setTimeout(() => onToasts((o) => o.filter((x) => x.id !== id)), undo || bad ? 9000 : 4000); };
    const fail = (e: unknown) => { const k = errorKey(e); toast(t(k.key, k.vars), undefined, true); };
    return { repo, codec, fonts, lang, t, toast: (a, b) => toast(a, b), fail, ask: (a) => new Promise((done) => onAsk({ ...a, done: (x) => { onAsk(null); done(x); } })), run: async (fn, ok) => { try { const r = await fn(); if (ok) toast(ok); return r; } catch (e) { fail(e); return undefined; } }, add: { ...add, open: (target = {}, mode) => setAdd({ target, mode }), close: () => setAdd({ target: null }) }, wide, selected, select, save: saver ?? download };
  }, [repo, codec, fonts, lang, add, wide, selected, onToasts, onAsk, saver]);
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>;
}
/** Hands a finished file to the browser. True means the browser accepted it, not that a copy was verified. */
async function download(b: Blob, name: string): Promise<boolean> { const u = URL.createObjectURL(b); const a = document.createElement('a'); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); return true; }
export { ConflictError };
export type { Row };
