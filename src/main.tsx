import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import './ui/app.css';
import { workerClient } from './storage/client';
import { Repo } from './domain/repo';
import { browserCodec } from './ui/codec';
import { Shell } from './ui/shell';
import type { Fonts } from './docs/pdf';
import { Recovery, StuckNote } from './ui/recovery';
import { offline } from './ui/offline';
import { licence } from './licence/licence';
import { sync } from './sync/live';
import type { BootStatus } from './storage/engine';

let fontP: Promise<Fonts> | null = null;
const fonts = () => (fontP ??= Promise.all(['NotoSans_400Regular', 'NotoSans_700Bold', 'NotoNastaliqUrdu_400Regular', 'NotoNastaliqUrdu_700Bold'].map(async (n) => { const r = await fetch(`/fonts/${n}.ttf`); if (!r.ok) throw new Error('font'); return new Uint8Array(await r.arrayBuffer()); })).then(([sans, sansBold, urdu, urduBold]) => ({ sans: sans!, sansBold: sansBold!, urdu: urdu!, urduBold: urduBold! })).catch((e) => { fontP = null; throw e; }));
let fatal: (m: string) => void = () => {};
const client = workerClient(new Worker(new URL('./storage/worker.ts', import.meta.url), { type: 'module' }), (m) => fatal(m)); const repo = new Repo(client);
function Root() {
  const [s, set] = useState<BootStatus | null>(null), [err, setErr] = useState(''), [slow, setSlow] = useState(false);
  useEffect(() => { fatal = setErr; const timer = setTimeout(() => setSlow(true), 8000); client.start().then(async (x) => { if (x.state === 'ready') { await Promise.all([repo.load(), licence.refresh()]); void offline.start(() => repo.status?.state === 'ready'); sync.start(repo); } repo.status = x; set(x); }).catch((e) => setErr(e instanceof Error ? e.message : String(e))).finally(() => { clearTimeout(timer); setSlow(false); }); return () => clearTimeout(timer); }, []);
  if (err) return <Recovery client={client} status={{ state: 'recover', reason: 'openFailed', detail: err, orphans: [], previous: null }} />;
  if (!s) return <main><p role="status">Opening Site Sathi…</p>{slow && <StuckNote client={client} />}</main>;
  if (s.state === 'recover') return <Recovery client={client} status={s} />;
  return <Shell repo={repo} codec={browserCodec} fonts={fonts} />;
}
createRoot(document.getElementById('root')!).render(<Root />);
