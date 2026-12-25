import { expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
/** The files .vercelignore leaves out, by git's own matching, which uses the same pattern rules. */
const ignored = (files: string[], rules: string) => { const d = mkdtempSync(join(tmpdir(), 'ss-ign-')); execFileSync('git', ['init', '-q', d]); writeFileSync(join(d, '.git/info/exclude'), rules); try { return execFileSync('git', ['-C', d, 'check-ignore', '--no-index', '--stdin'], { input: files.join('\n'), encoding: 'utf8' }).trim().split('\n'); } catch (e) { if ((e as { status?: number }).status === 1) return []; throw e; } };
it('the host receives every file the build needs, and no tests, guides or backups', () => {
  const rules = readFileSync('.vercelignore', 'utf8'), need = [...['src', 'public', 'scripts', 'api', 'server'].flatMap(walk), 'package.json', 'package-lock.json', 'site-info.json', 'index.html', 'vercel.json', 'vite.config.ts', 'tsconfig.json'];
  expect(need).toContain('src/docs/build.ts'); expect(ignored(need, rules)).toEqual([]); const out = ['docs/SETUP.md', 'tests/core.test.ts', 'release/a.zip', 'dist/index.html', 'old.ssdb', 'x/y.ssp']; expect(ignored(out, rules)).toEqual(out); expect(ignored(need, 'docs')).toContain('src/docs/build.ts');
});
