// @vitest-environment jsdom
/** SNAP=dir writes page markup for an approximate look with a print renderer. Not a browser test. */
import './domsetup';
import { screen as env, urls } from './domsetup';
import { act } from '@testing-library/react';
import { mkdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { open } from './ui';
import { rich } from './rich';
it.skipIf(!process.env.SNAP)('markup', async () => {
  const dir = process.env.SNAP!; mkdirSync(dir, { recursive: true }); for (const wide of [false, true]) { env.wide = wide; const ui = await open(); let r!: Awaited<ReturnType<typeof rich>>; await act(async () => { r = await rich(ui.repo); });
    const shot = async (n: string) => { await ui.settle(); await ui.settle(); let h = document.body.innerHTML; for (const [u, b] of urls) if (h.includes(u)) h = h.replaceAll(u, `data:${b.type};base64,${Buffer.from(await b.arrayBuffer()).toString('base64')}`); writeFileSync(`${dir}/${wide ? 'wide' : 'phone'}-${n}.html`, `<!doctype html><html lang="${document.documentElement.lang}" dir="${document.dir || 'ltr'}"><meta charset="utf-8"><link rel="stylesheet" href="app.css"><body>${h}</body></html>`); };
    for (const l of ['en', 'ur'] as const) { await act(async () => { const x = ui.repo.tx(); x.settings({ lang: l }); await x.commit(); }); for (const [n, p] of [['home', 'home'], ['project', `project/${r.p.id}`], ['money', `project/${r.p.id}/money`], ['order', `order/${r.o.id}`], ['drawing', `drawing/${r.d.id}?rev=${r.B.id}`], ['quote', `quote/${r.q.id}`], ['library', 'library'], ['cut', `cutlist/${r.cut.id}`], ['staff', 'employees'], ['attendance', 'employees/attendance'], ['employee', `employee/${r.man.id}`], ['clerk', `employee/${r.clerk.id}`]] as const) { await ui.go(p); await shot(`${l}-${n}`); } } ui.close(); }
}, 60000);
