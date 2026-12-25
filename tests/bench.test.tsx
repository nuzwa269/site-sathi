// @vitest-environment jsdom
/** Measured with BENCH=1. Real SQLite engine in memory and the real screen code in jsdom: this is not a phone and not a browser. */
import './domsetup';
import { act, cleanup, fireEvent } from '@testing-library/react';
import { writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { open } from './ui';
import { row } from './env';
import { Repo } from '../src/domain/repo';
import { addTextClip } from '../src/domain/ops';
import { normalize } from '../src/core/text';
import type { Row } from '../src/core/schema';
afterEach(cleanup);
const p95 = (l: number[]) => { const s = [...l].sort((a, b) => a - b); return Math.round(s[Math.ceil(s.length * 0.95) - 1]! * 10) / 10; }; const W = ['hinge', 'قبضہ', 'tile', 'ٹائل', 'plywood', 'دروازہ', 'kitchen', 'cement', 'paint', 'رنگ', 'window', 'steel'];
const clips = (n: number): Row[] => Array.from({ length: n }, (_, i) => row('clip', { kind: 'text', title: `${W[i % 12]} ${i}`, text: `${W[(i * 7) % 12]} ${W[(i * 5) % 12]} note ${i} for the site`, tags: [W[(i * 3) % 12]!], source: 'typed', date: '2026-12-01', uses: 0 }));
const out: Record<string, unknown> = { cpu: cpus()[0]?.model, node: process.version, environment: 'jsdom + SQLite WASM in memory, no browser' }; const fill = async (ui: Awaited<ReturnType<typeof open>>, rows: Row[]) => { for (let i = 0; i < rows.length; i += 5000) await ui.engine.commit({ puts: rows.slice(i, i + 5000).map((r) => ({ row: r, expect: 0 })) }, `b${i}`); };
describe.skipIf(!process.env.BENCH)('benchmark', () => {
  it('10,000 text clips', async () => {
    const ui = await open(); await fill(ui, clips(10000)); const t0 = performance.now(); await act(async () => { await ui.repo.load(); }); out.load10k = Math.round(performance.now() - t0); const find: number[] = [], save: number[] = [], type: number[] = [];
    for (let i = 0; i < 100; i++) { const q = normalize(`${W[i % 12]!.slice(0, 2 + (i % 4))}`); const a = performance.now(); const l = ui.repo.list('clip').filter((c) => ui.repo.matches(c, q)); find.push(performance.now() - a); expect(l.length).toBeGreaterThan(0); }
    for (let i = 0; i < 60; i++) { const a = performance.now(); const x = ui.repo.tx(); addTextClip(x, `new note ${i}`); await act(async () => { await x.commit(); }); save.push(performance.now() - a); }
    await ui.go('library'); const s = document.querySelector<HTMLInputElement>('input[type=search]')!; for (let i = 0; i < 20; i++) { const a = performance.now(); await act(async () => { fireEvent.change(s, { target: { value: `${W[i % 12]} ${i}` } }); }); type.push(performance.now() - a); } expect(document.querySelectorAll('.gal .tick').length).toBeLessThanOrEqual(60);
    Object.assign(out, { search10kP95ms: p95(find), saveTextP95ms: p95(save), typeAndRenderP95ms: p95(type) }); expect(p95(find)).toBeLessThan(500); expect(p95(save)).toBeLessThan(500); expect(p95(type)).toBeLessThan(500);
  }, 90000);
  it('100,000 records', async () => {
    const ui = await open(); await fill(ui, clips(100000)); const r = new Repo(ui.client); let a = performance.now(); await r.load(); out.load100kMs = Math.round(performance.now() - a); const f: number[] = []; for (let i = 0; i < 20; i++) { a = performance.now(); r.list('clip').filter((c) => r.matches(c, normalize(W[i % 12]!))); f.push(performance.now() - a); } out.search100kP95ms = p95(f); const s: number[] = []; for (let i = 0; i < 15; i++) { a = performance.now(); const x = r.tx(); addTextClip(x, `n ${i}`); await x.commit(); s.push(performance.now() - a); } out.save100kP95ms = p95(s); a = performance.now(); const b = await ui.client.exportFile({ kind: 'full' }, 'x'); out.export100kMs = Math.round(performance.now() - a); out.export100kMB = Math.round(b.blob.size / 104857.6) / 10; writeFileSync('docs/benchmark.json', `${JSON.stringify(out, null, 2)}\n`);
  }, 110000);
});
