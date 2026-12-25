/** Packs the finished site for Vercel Drop: dist plus the routing and header rules, without any build step. */
import { Buffer } from 'node:buffer';
import { zipSync } from 'fflate';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const { $schema, framework, cleanUrls, trailingSlash, rewrites, headers } = JSON.parse(readFileSync('vercel.json', 'utf8'));
const files = Object.fromEntries(walk('dist').map((f) => [relative('dist', f), new Uint8Array(readFileSync(f))]));
files['vercel.json'] = new Uint8Array(Buffer.from(JSON.stringify({ $schema, framework, cleanUrls, trailingSlash, rewrites, headers }, null, 2)));
mkdirSync('release', { recursive: true }); const z = zipSync(files, { level: 9 }); writeFileSync('release/SiteSathi-site.zip', z); console.log(`${Object.keys(files).length} files, ${(z.length / 1048576).toFixed(1)} MB`);
