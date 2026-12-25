// @vitest-environment jsdom
import { screen as env } from './domsetup';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { newProject, open } from './ui';
import { rich } from './rich';
import { file, fx } from './fx';
import { Recovery } from '../src/ui/recovery';
import { drafts } from '../src/ui/ctx';
import { tempVideo } from '../src/media/tempVideo';
afterEach(() => { cleanup(); env.wide = false; });
const key = async (k: Partial<KeyboardEventInit> & { code?: string; key: string }, on: Element = document.body) => { await act(async () => { fireEvent.keyDown(on, k); }); await act(async () => { await new Promise((r) => setTimeout(r, 20)); }); };
describe('wide layout', () => {
  it('every menu entry acts, and menus work from the keyboard', async () => {
    env.wide = true; const ui = await open(); let r!: Awaited<ReturnType<typeof rich>>; await act(async () => { r = await rich(ui.repo); }); Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => {}, read: undefined, readText: async () => 'QX' }, configurable: true }); const heads = [...document.querySelectorAll<HTMLButtonElement>('[data-m]')].map((x) => x.dataset.m!); expect(heads).toEqual(['File', 'Edit', 'View', 'Clipboard', 'Organize', 'Tools', 'Settings', 'Help']); const dead: string[] = [];
    for (const h of heads) { const openMenu = async () => { await act(async () => { fireEvent.click(document.querySelector(`[data-m=${h}]`)!); }); return [...document.querySelectorAll<HTMLButtonElement>('.pop button')]; }; const n = (await openMenu()).length; await act(async () => { fireEvent.click(document.querySelector(`[data-m=${h}]`)!); });
      for (let i = 0; i < n; i++) { await ui.go('project/x'); await ui.go(`clip/${r.note.id}`); const l = await openMenu(); const name = l[i]!.textContent!; const was = document.documentElement.outerHTML.replace(/<div class="pop".*?<\/div>/s, ''), at = location.href, v = ui.repo.version; await act(async () => { fireEvent.click(l[i]!); }); await ui.settle(); const now = document.documentElement.outerHTML; if (now.replace(/aria-expanded="\w+"/g, '') === was.replace(/aria-expanded="\w+"/g, '') && location.href === at && ui.repo.version === v) dead.push(`${h} > ${name}`); for (const d of [...document.querySelectorAll('[role=dialog]')]) await key({ key: 'Escape' }, d); if (!ui.repo.live('clip', r.note.id)) await act(async () => { const x = ui.repo.tx(); x.restore(r.note.id); await x.commit(); }); if (ui.repo.settings.lang !== 'en') await act(async () => { const x = ui.repo.tx(); x.settings({ lang: 'en' }); await x.commit(); }); } }
    expect(dead).toEqual([]); const f = document.querySelector<HTMLElement>('[data-m=File]')!; f.focus(); await key({ key: 'ArrowRight' }, f); expect((document.activeElement as HTMLElement).dataset.m).toBe('Edit'); await key({ key: 'ArrowDown' }, document.activeElement!); expect(document.activeElement!.closest('.pop')).toBeTruthy(); await key({ key: 'Escape' }, document.activeElement!); expect(document.querySelector('.pop')).toBeNull();
    await act(async () => { dispatchEvent(new Event('ss-tree')); }); const s = document.querySelector<HTMLElement>('.split')!; const w = s.getAttribute('aria-valuenow'); await key({ key: 'ArrowRight' }, s); expect(document.querySelector('.split')!.getAttribute('aria-valuenow')).not.toBe(w);
  });
  it('dropping files saves stills where you are and never a video', async () => {
    env.wide = true; const ui = await open(); const p = await newProject(ui, 'House 07'); await ui.go(`project/${p.id}/clips`); const d = { files: [file(fx('plain.jpg'), 'a.jpg'), file(fx('v.mp4'), 'b.mp4')], types: ['Files'], getData: () => '' }; await act(async () => { fireEvent.drop(document.querySelector('.wide')!, { dataTransfer: d }); }); await ui.settle(); await ui.settle(); expect(ui.repo.list('clip').map((c) => c.d.fileName)).toEqual(['a.jpg']); expect(ui.repo.list('link', p.id)).toHaveLength(1); expect(location.pathname).toBe('/app/video'); expect(tempVideo.file()).toBeTruthy(); await ui.go('home'); expect(tempVideo.file()).toBeNull();
  });
});
describe('keyboard and dialogs', () => {
  it('shortcuts act, stay quiet while typing, and can be switched off', async () => {
    const ui = await open(); await key({ key: 'p', code: 'KeyP', altKey: true }); expect(location.pathname).toBe('/app/projects'); await key({ key: 'n', code: 'KeyN', altKey: true }); expect(document.querySelector('[role=dialog]')).toBeTruthy(); await key({ key: 'Escape' }, document.querySelector('[role=dialog]')!); expect(document.querySelector('[role=dialog]')).toBeNull(); await ui.go('library'); const s = document.querySelector<HTMLInputElement>('input[type=search]')!; await key({ key: '/' }); expect(document.activeElement).toBe(s); await key({ key: 'h', code: 'KeyH', altKey: true }, s); expect(location.pathname).toBe('/app/library'); await act(async () => { const x = ui.repo.tx(); x.settings({ shortcuts: false }); await x.commit(); }); s.blur(); await key({ key: 'h', code: 'KeyH', altKey: true }); expect(location.pathname).toBe('/app/library');
  });
  it('a dialog keeps the focus inside and gives it back; closing with text asks first', async () => {
    const ui = await open(); await ui.go('projects'); const b = ui.btn('New project'); b.focus(); await ui.click('New project'); const d = document.querySelector<HTMLElement>('[role=dialog]')!; expect(d.contains(document.activeElement)).toBe(true); const all = [...d.querySelectorAll<HTMLElement>('button:not([disabled]),input,select')]; all.at(-1)!.focus(); await key({ key: 'Tab' }, all.at(-1)!); expect(d.contains(document.activeElement)).toBe(true); await ui.fill('Project title', 'x'); await ui.click('Cancel'); await ui.see('Discard the changes?'); await ui.click('Discard'); expect(document.querySelector('[role=dialog]')).toBeNull(); expect(drafts.has()).toBe(false);
  });
  it('a required field explains itself and is linked to its message', async () => { const ui = await open(); await ui.go('projects'); await ui.click('New project'); await ui.click('Save'); const f = ui.field('Project title'); expect(f.getAttribute('aria-invalid')).toBe('true'); expect(document.getElementById(f.getAttribute('aria-describedby')!)!.textContent).toBe('This is needed.'); });
});
describe('recovery page', () => {
  it('offers a way out and never an empty start by itself', async () => { const ui = await open(); const client = ui.client; ui.close(); const v = render(<Recovery client={client} status={{ state: 'recover', reason: 'openFailed', detail: 'x', orphans: [], previous: null } as never} />); expect(v.container.textContent).toMatch(/Site Sathi/); expect(v.container.querySelectorAll('button').length).toBeGreaterThan(0); });
});
