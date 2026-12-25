/** Builds the service worker with an explicit list of public files, then checks that nothing else was shipped. */
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pages } from './pages.mjs';
const dist = new URL('../dist/', import.meta.url).pathname;
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const info = JSON.parse(readFileSync(new URL('../site-info.json', import.meta.url), 'utf8')), days = Number(/trialDays: (\d+),/.exec(readFileSync(new URL('../src/licence/config.ts', import.meta.url), 'utf8'))[1]);
for (const [name, html] of Object.entries(pages({ ...info, days }))) writeFileSync(join(dist, name), html);
if (!info.seller || !info.contact) console.warn('site-info.json: seller and contact are empty, so the public pages say that they are not final.');
const files = walk(dist).map((p) => `/${relative(dist, p)}`).sort();
const ALLOW = [/^\/index\.html$/, /^\/(?:404|about|privacy|terms)\.html$/, /^\/manifest\.webmanifest$/, /^\/sw\.js$/, /^\/icons\/[\w-]+\.png$/, /^\/fonts\/[\w]+\.ttf$/, /^\/fonts\/OFL\.txt$/, /^\/pdffonts\/[\w-]+(?:\.(?:pfb|ttf))?$/, /^\/assets\/[\w.-]+\.(?:js|mjs|css|wasm)$/];
const odd = files.filter((f) => !ALLOW.some((r) => r.test(f)));
if (odd.length) { console.error('Unexpected files in the build:', odd); process.exit(1); }
const assets = files.filter((f) => !['/sw.js', '/404.html', '/about.html', '/privacy.html', '/terms.html'].includes(f) && !/LICENSE|OFL/.test(f));
const h = createHash('sha256'); for (const f of assets) h.update(f).update(readFileSync(join(dist, f))); const version = h.digest('hex').slice(0, 12);
await build({ entryPoints: [new URL('../src/sw/sw.ts', import.meta.url).pathname], outfile: join(dist, 'sw.js'), bundle: true, minify: true, format: 'iife', target: 'es2022', define: { __VERSION__: JSON.stringify(version), __ASSETS__: JSON.stringify(assets) }, legalComments: 'none' });
if (process.env.SITESATHI_SHARE_TARGET === '1') { // only after the local handler was verified on a real device: see docs/SETUP.md
  const p = join(dist, 'manifest.webmanifest'), m = JSON.parse(readFileSync(p, 'utf8'));
  m.share_target = { action: '/share-target', method: 'POST', enctype: 'multipart/form-data', params: { title: 'title', text: 'text', url: 'url', files: [{ name: 'files', accept: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] }] } }; writeFileSync(p, JSON.stringify(m, null, 2));
}
const size = assets.reduce((n, f) => n + statSync(join(dist, f)).size, 0); console.log(`service worker ${version}: ${assets.length} files, ${(size / 1048576).toFixed(1)} MB offline`);
