import { useEffect, useState } from 'react';
import { go, useApp, useRoute } from './ctx';
import { Btn } from './kit';
export interface Shared { files: File[]; text: string }
let held: Shared | null = null;
export const takeShared = (): Shared | null => { const h = held; held = null; return h; };
/** Picks up a share that the service worker kept in memory. Nothing was written, and the address holds only a random key. */
export function SharePage() {
  const { t, add } = useApp(); const k = useRoute().query.get('k'); const [none, setNone] = useState(false);
  useEffect(() => { let live = true; const sw = navigator.serviceWorker?.controller; if (!sw || !k) { setNone(true); return; } const c = new MessageChannel(); const timer = setTimeout(() => live && setNone(true), 5000); c.port1.onmessage = (e) => { clearTimeout(timer); if (!live) return; const d = e.data as Shared | null; if (!d) { setNone(true); return; } held = d; go('home', true); add.open({}, 'share'); }; sw.postMessage({ t: 'claim', k }, [c.port2]); return () => { live = false; clearTimeout(timer); }; }, [k]);  
  return <div className="card stack"><p role="status">{none ? t('The shared item is no longer available. Share it again, or add it here from the gallery.') : t('Receiving…')}</p>{none && <div><Btn kind="pri" onClick={() => add.open()}>{t('Add')}</Btn></div>}</div>;
}
