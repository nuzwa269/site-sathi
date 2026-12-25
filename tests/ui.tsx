/** Drives the real interface in jsdom against the real storage engine. Only pictures (canvas) and fonts are stand-ins. */
import { act, cleanup, fireEvent, render, waitFor, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { expect } from 'vitest';
import { makeEnv } from './env';
import { fx } from './fx';
import { Engine } from '../src/storage/engine';
import { directClient, type Client } from '../src/storage/client';
import { Repo } from '../src/domain/repo';
import { Shell } from '../src/ui/shell';
import { drafts, go, resetRoute } from '../src/ui/ctx';
import type { Codec } from '../src/ui/codec';
import { sha256 } from '../src/core/hash';
import { jpegOrientation, stripMetadata } from '../src/media/scan';
import type { Fonts } from '../src/docs/pdf';
import { rotatePoint } from '../src/media/geometry';

const FONT = (n: string) => new Uint8Array(readFileSync(`public/fonts/${n}.ttf`));
export const fonts = async (): Promise<Fonts> => ({ sans: FONT('NotoSans_400Regular'), sansBold: FONT('NotoSans_700Bold'), urdu: FONT('NotoNastaliqUrdu_400Regular'), urduBold: FONT('NotoNastaliqUrdu_700Bold') });
export const flattened: { shapes: number; rotation: number; pts: [number, number][] }[] = [];
const u8 = async (b: Blob) => new Uint8Array(await b.arrayBuffer());
export const fakeCodec: Codec = {
  size: async (b) => { const x = await u8(b); void jpegOrientation(x); return { width: 120, height: 80 }; }, toJpeg: async () => fx('plain.jpg'),
  thumb: async () => { const b = fx('plain.jpg'); return { digest: `sha_${await sha256(b)}`, mime: 'image/jpeg', bytes: b }; },
  clean: async (b, m) => ({ bytes: stripMetadata(b), mime: m as 'image/jpeg', width: 120, height: 80 }), sideBySide: async (p) => p[0]!,
  flatten: async (_b, a, name) => { flattened.push({ shapes: a.shapes.length, rotation: a.rotation, pts: a.shapes.flatMap((s) => s.pts.map((p) => rotatePoint(p, a.rotation, a.width, a.height) as [number, number])) }); const b = fx('a.png'); return { digest: `sha_${await sha256(b)}`, bytes: b, mime: 'image/png', kind: 'png', size: b.length, image: true, ext: 'png', name, stillOnly: false, width: 120, height: 80 } as never; },
};
export interface Saved { name: string; blob: Blob }
export async function open(adapter: 'sqlite' | 'idb' = 'sqlite', o: { setup?: boolean; saver?: (b: Blob, n: string) => Promise<boolean>; env?: Awaited<ReturnType<typeof makeEnv>>; path?: string; wide?: boolean } = {}) {
  const e = o.env ?? await makeEnv(adapter); const saved: Saved[] = []; const saver = o.saver ?? (async (blob: Blob, name: string) => { saved.push({ name, blob }); return true; });
  const boot = async () => { const engine = new Engine(e.env); const client: Client = directClient(engine); const st = await client.start(); expect(st.state).toBe('ready'); const repo = new Repo(client); await repo.load(); repo.status = st; return { engine, client, repo }; };
  history.replaceState({}, '', `/app/${o.path ?? ''}`); resetRoute(); let b = await boot(); if (o.setup !== false && !b.repo.settings.setupDone) { const x = b.repo.tx(); x.settings({ setupDone: true }); await x.commit(); }
  const show = () => render(<Shell repo={b.repo} codec={fakeCodec} fonts={fonts} saver={saver} />); let v = show();
  const ui = {
    env: e, saved, saver, get repo(): Repo { return b.repo; }, get engine(): Engine { return b.engine; }, get client(): Client { return b.client; }, get root(): HTMLElement { return v.container; },
    /** Closes the page and starts it again on the same stored data. */
    async reload(path?: string): Promise<void> { v.unmount(); cleanup(); if (path !== undefined) history.replaceState({}, '', `/app/${path}`); resetRoute(); b = await boot(); v = show(); await ui.settle(); },
    async settle(): Promise<void> { await act(async () => { await new Promise((r) => setTimeout(r, 15)); }); },
    top(): HTMLElement { const d = [...document.querySelectorAll<HTMLElement>('[role=dialog]')]; return d.length ? d[d.length - 1]! : (document.querySelector('.shell, .wide') ?? document.body) as HTMLElement; },
    async go(p: string): Promise<void> { await act(async () => { go(p); }); await ui.settle(); },
    btn(name: string | RegExp, n = 0, root: HTMLElement = ui.top()): HTMLButtonElement { const l = within(root).queryAllByRole('button', { name }); if (!l[n]) throw new Error(`No button ${name}. There are: ${within(root).queryAllByRole('button').map((x) => x.getAttribute('aria-label') ?? x.textContent).join(' | ')}`); return l[n] as HTMLButtonElement; },
    async click(name: string | RegExp, n = 0, root?: HTMLElement) { const b2 = ui.btn(name, n, root ?? ui.top()); expect(b2.disabled, `button ${name} is disabled`).toBe(false); await act(async () => { fireEvent.click(b2); }); await ui.settle(); for (let i = 0; i < 400 && b2.isConnected && b2.getAttribute('aria-busy'); i++) await ui.settle(); },
    field(label: string, n = 0): HTMLInputElement { const l = [...ui.top().querySelectorAll('label.f')].filter((x) => x.querySelector('span')?.textContent?.replace(/ \*$/, '').replace(/ \([A-Z]{3}\)$/, '') === label); const el = l[n]?.querySelector<HTMLInputElement>('input,textarea,select'); if (!el) throw new Error(`No field ${label}. There are: ${[...ui.top().querySelectorAll('label.f')].map((x) => x.querySelector('span')?.textContent).join(' | ')}`); return el; },
    async fill(label: string, v2: string, n = 0) { const el = ui.field(label, n); await act(async () => { fireEvent.change(el, { target: { value: v2 } }); fireEvent.blur(el); }); },
    async pick(label: string, option: string | RegExp, n = 0) { const el = ui.field(label, n) as unknown as HTMLSelectElement; const o2 = [...el.options].find((x) => (typeof option === 'string' ? x.text === option : option.test(x.text))); if (!o2) throw new Error(`No option ${option} in ${label}: ${[...el.options].map((x) => x.text).join(' | ')}`); await ui.fill(label, o2.value, n); },
    async check(text: string | RegExp) { const l = [...ui.top().querySelectorAll('label.check')].find((x) => (typeof text === 'string' ? x.textContent!.includes(text) : text.test(x.textContent!))); if (!l) throw new Error(`No box ${text}`); await act(async () => { fireEvent.click(l.querySelector('input')!); }); await ui.settle(); },
    async files(testid: string, fs: File[]) { const el = document.querySelector<HTMLInputElement>(`[data-testid=${testid}]`); if (!el) throw new Error(`No input ${testid}`); await act(async () => { fireEvent.change(el, { target: { files: fs } }); }); await ui.settle(); await ui.settle(); },
    text: () => document.body.textContent ?? '', async see(s: string | RegExp) { await waitFor(() => { const x = document.body.textContent ?? ''; expect(typeof s === 'string' ? x.includes(s) : s.test(x), `expected to see ${s} in: ${x.slice(0, 1500)}`).toBe(true); }, { timeout: 12000 }); }, unseen(s: string) { expect(document.body.textContent).not.toContain(s); },
    dirty: () => drafts.has(), close: () => { v.unmount(); cleanup(); },
  };
  await ui.settle(); return ui;
}
export type Ui = Awaited<ReturnType<typeof open>>;
export async function newProject(ui: Ui, title: string, more: { site?: string } = {}) { await ui.go('projects'); await ui.click('New project'); await ui.fill('Project title', title); if (more.site) await ui.fill('Site address', more.site); await ui.click('Save'); await ui.see(title); return ui.repo.list('project').find((p) => p.d.title === title)!; }
export async function addRoom(ui: Ui, pid: string, name: string, inside?: string) { await ui.go(`project/${pid}/rooms`); await ui.click('Add', 0, document.querySelector('[role=tabpanel]') as HTMLElement); await ui.fill('Name', name); if (inside) await ui.pick('Inside', inside); await ui.click('Save'); return ui.repo.list('zone', pid).find((z) => z.d.name === name)!; }
