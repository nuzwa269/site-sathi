import { drafts } from './ctx';
export interface OfflineState { ready: boolean; text: string; update: boolean; held: boolean; canInstall: boolean; installed: boolean }
interface InstallEvent extends Event { prompt(): Promise<void> }
let s: OfflineState = { ready: false, text: 'Preparing offline use', update: false, held: false, canInstall: false, installed: false }; const subs = new Set<() => void>(); const set = (p: Partial<OfflineState>) => { s = { ...s, ...p }; for (const f of subs) f(); };
let reg: ServiceWorkerRegistration | null = null, prompt: InstallEvent | null = null, busy = 0, applying = false;
const held = () => drafts.has() || busy > 0;
export const offline = {
  get: () => s, subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; },
  /** "Offline ready" needs both: every shell file is in the cache, and the storage adapter passed its test. */
  async start(adapterOk: () => boolean) {
    drafts.subscribe(() => set({ held: held() })); set({ installed: typeof matchMedia !== 'undefined' && matchMedia('(display-mode: standalone)').matches });
    addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e as InstallEvent; set({ canInstall: true }); }); addEventListener('appinstalled', () => set({ canInstall: false, installed: true }));
    if (!('serviceWorker' in navigator)) { set({ text: 'This browser cannot work offline' }); return; }
    try {
      reg = await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }); const watch = (w: ServiceWorker | null) => w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) set({ update: true, held: held() }); if (w.state === 'activated') void this.verify(adapterOk); });
      watch(reg.installing); reg.addEventListener('updatefound', () => watch(reg!.installing)); if (reg.waiting && navigator.serviceWorker.controller) set({ update: true, held: held() });
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (applying) location.reload(); }); await navigator.serviceWorker.ready; await this.verify(adapterOk); setInterval(() => void reg?.update().catch(() => {}), 3600000);
    } catch { set({ text: 'Offline use could not be prepared. Reload once with a connection.' }); }
  },
  async verify(adapterOk: () => boolean) { const w = reg?.active; if (!w) return; const r = await new Promise<{ ok: boolean }>((done) => { const c = new MessageChannel(); const t = setTimeout(() => done({ ok: false }), 8000); c.port1.onmessage = (e) => { clearTimeout(t); done(e.data as { ok: boolean }); }; w.postMessage({ t: 'verify' }, [c.port2]); }); set(r.ok && adapterOk() ? { ready: true, text: 'Offline ready' } : { ready: false, text: 'Offline use is not complete yet. Reload once with a connection.' }); },
  /** The new version waits for unsaved edits and running exports; it never restarts the app by itself. */
  apply() { if (held() || !reg?.waiting) return; applying = true; reg.waiting.postMessage({ t: 'activate' }); }, async install() { await prompt?.prompt(); prompt = null; set({ canInstall: false }); }, hold(on: boolean) { busy += on ? 1 : -1; set({ held: held() }); },
};
