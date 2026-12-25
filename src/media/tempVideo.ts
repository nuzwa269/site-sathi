/**
 * Temporary video session (F19). Lives in this module's memory and nowhere else: no storage, no worker message,
 * no console output, no history entry. The blob, its name and its URL are dropped together.
 */
export interface TempEnv {
  now(): number; mono(): number;
  createURL(b: Blob): string; revokeURL(u: string): void;
  setTimer(fn: () => void, ms: number): unknown; clearTimer(t: unknown): void;
}
const browserEnv: TempEnv = {
  now: () => Date.now(), mono: () => performance.now(),
  createURL: (b) => URL.createObjectURL(b), revokeURL: (u) => URL.revokeObjectURL(u),
  setTimer: (f, ms) => setTimeout(f, ms), clearTimer: (t) => clearTimeout(t as number),
};
export type ClearReason = 'manual' | 'expired' | 'hidden' | 'pagehide' | 'replaced';
export class TempVideoSession {
  #file: File | null = null; #url: string | null = null; #wall = 0; #mono = 0; #ms = 0; #timer: unknown = null;
  #listeners = new Set<() => void>(); #stop = new Set<() => void>();
  lastClear: ClearReason | null = null;
  constructor(private env: TempEnv = browserEnv) {}
  /** Expiry counts from selection and is never renewed. */
  start(file: File, minutes = 15) {
    this.clear('replaced');
    const m = Math.min(60, Math.max(1, Math.round(minutes) || 15));
    this.#file = file; this.#ms = m * 60000; this.#wall = this.env.now(); this.#mono = this.env.mono(); this.lastClear = null;
    this.#timer = this.env.setTimer(() => this.check(), this.#ms);
    this.#emit();
  }
  /** Either clock passing the deadline ends the session; a clock moved backwards also ends it. */
  remaining(): number {
    if (!this.#file) return 0;
    const w = this.env.now() - this.#wall, p = this.env.mono() - this.#mono;
    if (w < -1000) return 0;
    return Math.max(0, this.#ms - Math.max(w, p));
  }
  get active() { return this.check(); }
  check(): boolean { if (this.#file && this.remaining() <= 0) this.clear('expired'); return !!this.#file; }
  url(): string | null { if (!this.check()) return null; return (this.#url ??= this.env.createURL(this.#file!)); }
  file(): File | null { return this.check() ? this.#file : null; }
  /** Register a player teardown, run before the reference is dropped. */
  onStop(fn: () => void) { this.#stop.add(fn); return () => { this.#stop.delete(fn); }; }
  subscribe = (fn: () => void) => { this.#listeners.add(fn); return () => { this.#listeners.delete(fn); }; };
  clear(reason: ClearReason = 'manual') {
    if (!this.#file) return;
    for (const f of [...this.#stop]) { try { f(); } catch { /* player already gone */ } }
    if (this.#url) this.env.revokeURL(this.#url);
    this.env.clearTimer(this.#timer);
    this.#file = null; this.#url = null; this.#timer = null; this.#ms = 0;
    this.lastClear = reason; this.#emit();
  }
  /** Conservative lock safeguard: any loss of visibility ends the session. */
  bind(doc: Document, win: Window) {
    const vis = () => { if (doc.visibilityState !== 'visible') this.clear('hidden'); else this.check(); };
    const hide = () => this.clear('pagehide');
    const show = () => this.check();
    doc.addEventListener('visibilitychange', vis); win.addEventListener('pagehide', hide); win.addEventListener('beforeunload', hide);
    doc.addEventListener('freeze', hide); win.addEventListener('pageshow', show); win.addEventListener('focus', show);
    return () => { doc.removeEventListener('visibilitychange', vis); win.removeEventListener('pagehide', hide); win.removeEventListener('beforeunload', hide); doc.removeEventListener('freeze', hide); win.removeEventListener('pageshow', show); win.removeEventListener('focus', show); };
  }
  #emit() { for (const l of [...this.#listeners]) l(); }
}
export const tempVideo = new TempVideoSession();
