import type { Engine, EngineEvent } from './engine';
/**
 * One writer across tabs. The tab holding the Web Lock owns the database; other tabs send it their calls.
 * Calls are resent when ownership moves, and commits carry an id, so a resend can never apply twice.
 */
export interface Channel { post(m: unknown): void; onmessage: ((m: unknown) => void) | null }
export interface Locks { hold(name: string, steal: boolean, onOwned: () => Promise<void>, onLost: () => void): void }
type Msg =
  | { t: 'hello'; from: string } | { t: 'leader'; from: string } | { t: 'call'; from: string; id: string; m: string; a: unknown[] }
  | { t: 'reply'; to: string; id: string; ok: boolean; v: unknown } | { t: 'event'; from: string; e: EngineEvent } | { t: 'cancel'; op: string };
export const METHODS = new Set(['start', 'adopt', 'snapshot', 'marks', 'commit', 'getAsset', 'storage', 'exportFile', 'noteExport', 'inspect', 'restore', 'rollback', 'discardPrevious', 'merge', 'check', 'salvage', 'activeRef', 'syncState', 'syncNote', 'syncPack', 'syncMerge', 'syncAssets']);
/** Methods whose last argument is an operation name for progress and cancellation. */
const LONG: Record<string, number> = { exportFile: 1, inspect: 1, restore: 1 };
export const packError = (e: unknown) => { const x = e as Error & { code?: string; detail?: string; id?: string; current?: unknown }; return { name: x?.name ?? 'Error', message: x?.message ?? String(e), code: x?.code, detail: x?.detail, id: x?.id, current: x?.current }; };
export class Host {
  readonly id = Math.random().toString(36).slice(2) + Date.now().toString(36);
  leader = false; #pending = new Map<string, { m: string; a: unknown[]; ok: (v: unknown) => void; no: (e: unknown) => void }>(); #ops = new Map<string, AbortController>(); #n = 0; #boot: Promise<unknown> | null = null;
  onEvent: (e: EngineEvent) => void = () => {};
  constructor(private engine: Engine, private ch: Channel, private locks: Locks) {
    ch.onmessage = (m) => this.#recv(m as Msg);
    engine.onEvent = (e) => { this.ch.post({ t: 'event', from: this.id, e } satisfies Msg); this.onEvent(e); };
    this.#want(false); ch.post({ t: 'hello', from: this.id } satisfies Msg);
  }
  #want(steal: boolean) {
    this.locks.hold('sitesathi-writer', steal, async () => { this.leader = true; this.#boot = null; this.ch.post({ t: 'leader', from: this.id } satisfies Msg); this.#flush(); }, () => { this.leader = false; });
  }
  /** Used only after the person confirms that the other window is stuck. */
  takeOver() { this.#want(true); }
  #flush() { for (const [id, p] of [...this.#pending]) { if (this.leader) { this.#pending.delete(id); this.#run(p.m, p.a).then(p.ok, p.no); } else this.ch.post({ t: 'call', from: this.id, id, m: p.m, a: p.a } satisfies Msg); } }
  async #run(m: string, a: unknown[]): Promise<unknown> {
    if (!METHODS.has(m)) throw new Error('UnknownMethod');
    // The start result is shared: a second tab asks for it too, and must not start the engine again.
    if (m === 'start') { if (a[0]) this.#boot = null; const p = (this.#boot ??= this.engine.start(a[0] as never)); p.catch(() => { if (this.#boot === p) this.#boot = null; }); return p; }
    // An attempt that fails changes nothing, so it must not become the start result: every later call, a restore too, would repeat its error.
    if (m === 'adopt') { const before = this.#boot, p = this.engine.adopt(a[0] as never); this.#boot = p.catch(() => before ?? this.engine.start()); return p; }
    if (m !== 'salvage' && m !== 'activeRef') await (this.#boot ??= this.engine.start());
    const fn = (this.engine as unknown as Record<string, (...x: unknown[]) => Promise<unknown>>)[m]!.bind(this.engine);
    if (m in LONG) {
      const op = String(a[a.length - 1]), ac = new AbortController(); this.#ops.set(op, ac); let last = 0;
      const progress = (done: number, total: number) => { const n = Date.now(); if (n - last > 100 || done === total) { last = n; const e: EngineEvent = { t: 'progress', op, done, total }; this.onEvent(e); this.ch.post({ t: 'event', from: this.id, e } satisfies Msg); } };
      try { const r = await fn(a[0], progress, ac.signal); if (m === 'restore') this.#boot = Promise.resolve(r); return r; } finally { this.#ops.delete(op); }
    }
    const r = await fn(...a); if (m === 'rollback') this.#boot = Promise.resolve(r); return r;
  }
  call(m: string, a: unknown[]): Promise<unknown> {
    if (this.leader) return this.#run(m, a);
    return new Promise((ok, no) => { const id = `${this.id}:${this.#n++}`; this.#pending.set(id, { m, a, ok, no }); this.ch.post({ t: 'call', from: this.id, id, m, a } satisfies Msg); });
  }
  cancel(op: string) { this.#ops.get(op)?.abort(); this.ch.post({ t: 'cancel', op } satisfies Msg); }
  #recv(m: Msg) {
    if (m.t === 'hello' && this.leader) this.ch.post({ t: 'leader', from: this.id } satisfies Msg);
    else if (m.t === 'leader') { if (!this.leader) this.#flush(); }
    else if (m.t === 'call' && this.leader) this.#run(m.m, m.a).then((v) => this.ch.post({ t: 'reply', to: m.from, id: m.id, ok: true, v } satisfies Msg), (e) => this.ch.post({ t: 'reply', to: m.from, id: m.id, ok: false, v: packError(e) } satisfies Msg));
    else if (m.t === 'reply' && m.to === this.id) { const p = this.#pending.get(m.id); if (p) { this.#pending.delete(m.id); if (m.ok) p.ok(m.v); else p.no(m.v); } }
    else if (m.t === 'event') this.onEvent(m.e);
    else if (m.t === 'cancel') this.#ops.get(m.op)?.abort();
  }
}
