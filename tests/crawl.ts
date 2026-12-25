/** Presses every control on every page. Writing is refused during the crawl, so each press starts from the same records. */
import { act, fireEvent } from '@testing-library/react';
import { expect } from 'vitest';
import { open } from './ui';
import { rich, routes } from './rich';
import { TOOLS } from '../src/domain/calc';
import { leftovers, problems } from './look';
export async function crawl(part: number, parts: number, wide = false) {
  void wide; const ui = await open('sqlite'); let r!: Awaited<ReturnType<typeof rich>>; await act(async () => { r = await rich(ui.repo); const x = ui.repo.tx(); x.settings({ lang: 'ur' }); await x.commit(); });
  let acts = 0; const bump = () => { acts++; }; (ui.client as unknown as { commit: unknown }).commit = async () => { bump(); throw new Error('quota'); }; Object.defineProperty(ui.repo, 'client', { value: new Proxy(ui.repo.client, { get: (t, k: string) => (k === 'commit' ? async () => { bump(); throw new Error('quota'); } : (t as never)[k]) }), configurable: true });
  HTMLInputElement.prototype.click = bump; window.print = bump; Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => bump(), readText: async () => { bump(); return 'QX'; } }, configurable: true });
  const pages = [...routes(r), `estimate/new/${r.p.id}/${TOOLS[0]!.key}`, `estimate/new/${r.p.id}/paint`].filter((_, i) => i % parts === part); const dead: string[] = [], left = new Map<string, string>(), named = new Set<string>(); let pressed = 0;
  const list = () => [...document.querySelectorAll<HTMLButtonElement>('main button')]; const name = (b: Element) => b.getAttribute('aria-label') ?? b.textContent ?? '';
  const quiet = async () => { for (let i = 0; i < 4; i++) { const d = [...document.querySelectorAll('[role=dialog]')].pop(); if (!d) break; await act(async () => { d.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); }); await ui.settle(); const ask = [...document.querySelectorAll<HTMLButtonElement>('[role=dialog] .btn.bad')].pop(); if (ask) { await act(async () => { fireEvent.click(ask); }); await ui.settle(); } } for (const x of document.querySelectorAll<HTMLButtonElement>('.toast button:last-child')) await act(async () => { fireEvent.click(x); }); };
  for (const p of pages) {
    sessionStorage.clear(); await ui.go(p); await ui.settle(); const labels = list().map(name); const seen = new Set<string>();
    for (let i = 0; i < labels.length; i++) {
      const k = labels[i]!.replace(/\d+/g, '#'); if (seen.has(k)) continue; seen.add(k); if (location.pathname + location.search !== `/app/${p}` || list().length !== labels.length) { await quiet(); await ui.go('nowhere'); await ui.go(p); await ui.settle(); }
      const b = list()[i]; if (!b || name(b) !== labels[i] || b.disabled || b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-selected') === 'true' || b.getAttribute('aria-current') === 'true') continue; const at = location.href, html = document.body.innerHTML, a0 = acts, s0 = ui.saved.length, v = ui.repo.version; pressed++;
      await act(async () => { fireEvent.click(b); }); await ui.settle(); if (location.href === at && document.body.innerHTML === html && acts === a0 && ui.saved.length === s0 && ui.repo.version === v) dead.push(`${p}: ${labels[i]}`);
      expect(document.body.textContent, `${p}: ${labels[i]}`).not.toMatch(/یہ صفحہ دکھایا نہیں جا سکا/); const d = [...document.querySelectorAll<HTMLElement>('[role=dialog]')].pop(); if (d) { for (const x of leftovers(d)) left.set(x, `${p} > ${labels[i]}`); for (const x of problems(d)) named.add(`${p} > ${labels[i]}: ${x}`); } await quiet();
    }
  }
  return { dead, left: [...left].map(([a, b]) => `${b}: ${a}`), named: [...named], pressed };
}
