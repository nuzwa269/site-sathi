// @vitest-environment jsdom
import { screen as env } from './domsetup';
import { act, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { open, type Ui } from './ui';
import { rich, routes } from './rich';
import { leftovers, problems } from './look';
import { TOOLS } from '../src/domain/calc';
afterEach(() => { cleanup(); env.wide = false; });
async function walk(ui: Ui, r: Awaited<ReturnType<typeof rich>>, f: (p: string) => void) { for (const p of [...routes(r), ...TOOLS.map((t) => `estimate/new/${r.p.id}/${t.key}`)]) { await ui.go(p); if (/present|reports|clip\/|quote|designs/.test(p)) await ui.settle(); expect(ui.text(), p).not.toMatch(/This page could not be shown|یہ صفحہ دکھایا نہیں جا سکا/); f(p); } }
describe.each([['phone', false], ['wide screen', true]] as const)('every page, %s', (_n, wide) => {
  it('opens in English with named controls, then in Urdu with no English left', async () => {
    env.wide = wide; const ui = await open('sqlite'); let r!: Awaited<ReturnType<typeof rich>>; await act(async () => { r = await rich(ui.repo); }); const errs: string[] = []; const ce = console.error; console.error = (...a: unknown[]) => { errs.push(a.map(String).join(' ').slice(0, 300)); }; const bad: string[] = [];
    await walk(ui, r, (p) => { for (const x of problems(document.body)) bad.push(`${p}: ${x}`); }); expect([...new Set(bad)]).toEqual([]);
    await act(async () => { const x = ui.repo.tx(); x.settings({ lang: 'ur' }); await x.commit(); }); const left = new Map<string, string>(); await walk(ui, r, (p) => { expect(document.dir).toBe('rtl'); for (const s of leftovers(document.body)) if (!left.has(s)) left.set(s, p); }); expect([...left].map(([s, p]) => `${p}: ${s}`)).toEqual([]); console.error = ce; expect([...new Set(errs)]).toEqual([]);
  }, 60000);
});
