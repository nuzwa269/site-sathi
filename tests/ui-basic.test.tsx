// @vitest-environment jsdom
import './domsetup';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup } from '@testing-library/react';
import { act, fireEvent } from '@testing-library/react';
import { addRoom, fakeCodec, flattened, newProject, open } from './ui';
import { file, fx, pdf } from './fx';
import { urls } from './domsetup';
import { tempVideo } from '../src/media/tempVideo';
import { sha256 } from '../src/core/hash';
import { drafts } from '../src/ui/ctx';
void fakeCodec;
afterEach(cleanup);
describe('first use', () => {
  it('T05 starts in English on an Urdu device, asks only the kind of work, and starts empty', async () => {
    Object.defineProperty(navigator, 'language', { value: 'ur-PK', configurable: true });
    const ui = await open('sqlite', { setup: false }); await ui.see('What do you work on?'); expect(document.documentElement.lang).toBe('en'); expect(document.documentElement.dir).toBe('ltr');
    await ui.click('Construction'); await ui.see('Nothing saved yet'); expect(ui.repo.list('project')).toHaveLength(0); expect(ui.repo.list('clip')).toHaveLength(0);
    const p = await newProject(ui, 'House 07', { site: 'Plot 7, Street 3' }); expect(p.d.number).toMatch(/^P-/);
  });
});

describe('language and drafts', () => {
  it('T05 switching trade and language keeps drafts, records and the choice after reopening', async () => {
    const ui = await open(); const p = await newProject(ui, 'Kitchen شفیق'); await ui.click('Add', 0, document.querySelector('nav.nav') as HTMLElement); await ui.click('Note'); await ui.fill('Text', 'half typed note').catch(async () => { const a = ui.top().querySelector('textarea')!; await act(async () => { fireEvent.change(a, { target: { value: 'half typed note' } }); }); });
    expect(drafts.has()).toBe(true); await act(async () => { const x = ui.repo.tx(); x.settings({ lang: 'ur' }); await x.commit(); }); await ui.settle(); expect(document.dir).toBe('rtl'); expect(document.documentElement.lang).toBe('ur');
    expect([...document.querySelectorAll('textarea')].some((x) => x.value === 'half typed note')).toBe(true);
    await ui.reload('settings'); expect(ui.repo.settings.lang).toBe('ur'); expect(document.dir).toBe('rtl'); expect(ui.text()).not.toMatch(/Backup reminder|Text size|Language/); expect(ui.repo.get('project', p.id)?.d.title).toBe('Kitchen شفیق');
    const lang = [...document.querySelectorAll('button')].find((b) => b.textContent === 'English')!; await act(async () => { fireEvent.click(lang); }); await ui.settle(); expect(document.dir).toBe('ltr'); await ui.see('Backup reminder');
    await ui.pick('Kind of work', 'Carpentry'); await ui.settle(); expect(ui.repo.list('project')).toHaveLength(1); expect(ui.repo.settings.lang).toBe('en');
  });
});
describe('capture', () => {
  it('T03 Add goes to the visible room, and to the Inbox from Home', async () => {
    const ui = await open(); const p = await newProject(ui, 'House 07'); const k = await addRoom(ui, p.id, 'Kitchen'), b = await addRoom(ui, p.id, 'Bedroom');
    const add = async () => { await ui.click('Add', 0, document.querySelector('nav.nav') as HTMLElement); await ui.click('Note'); };
    await ui.go(`project/${p.id}/clips?room=${k.id}`); await add(); expect(ui.field('Save to').value).toBe(p.id); expect(ui.field('Room or zone').value).toBe(k.id); await ui.click('Close');
    await ui.go(`project/${p.id}/clips?room=${b.id}`); await add(); expect(ui.field('Room or zone').value).toBe(b.id); await ui.click('Close');
    await ui.go('home'); await add(); expect(ui.field('Save to').value).toBe(''); await ui.click('Close');
  });
  it('T02 denied clipboard and camera still leave typing and the gallery; T04 the note keeps its identity', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { read: async () => { throw new DOMException('no', 'NotAllowedError'); }, readText: async () => { throw new DOMException('no', 'NotAllowedError'); }, writeText: async () => { throw new DOMException('no', 'NotAllowedError'); } }, configurable: true });
    const ui = await open(); const p = await newProject(ui, 'House 07'); await ui.go('home'); await ui.click('Add', 0, document.querySelector('nav.nav') as HTMLElement); await ui.click('Paste'); await ui.see('The browser did not allow reading the clipboard');
    await act(async () => { fireEvent.change(ui.top().querySelector('textarea')!, { target: { value: 'Use soft-close hinges' } }); }); await ui.click('Save'); const c = ui.repo.list('clip')[0]!; expect(c.d.text).toBe('Use soft-close hinges');
    await ui.click('Add', 0, document.querySelector('nav.nav') as HTMLElement); await ui.files('gallery', [file(fx('plain.jpg'), 'IMG_1.jpg')]); await ui.click('Save'); expect(ui.repo.list('clip')).toHaveLength(2);
    await ui.go('inbox'); await ui.see('Use soft-close hinges'); await ui.go(`clip/${c.id}`); await ui.click('Assign'); await ui.pick('Save to', /House 07/); await ui.click('Assign'); expect(ui.repo.list('link', p.id)).toHaveLength(1); expect(ui.repo.list('clip').filter((x) => x.d.text)).toHaveLength(1); expect(ui.repo.list('clip').some((x) => x.id === c.id)).toBe(true);
    await ui.go(`clip/${c.id}`); await ui.click('Copy'); await ui.see('Not copied. Select the text and copy it yourself.');
  });
  it('T14/T15/T17 a PDF and a video together: only the PDF is stored', async () => {
    const ui = await open(); await ui.click('Add', 0, document.querySelector('nav.nav') as HTMLElement); await ui.files('file', [file(await pdf(), 'A-02.pdf', 'application/pdf'), file(fx('v.mp4'), 'site.mp4', 'video/mp4'), file(fx('v.webm'), 'photo.jpg', 'image/jpeg')]);
    await ui.click('Save'); expect(ui.repo.list('clip').map((c) => c.d.fileName)).toEqual(['A-02.pdf']); const all = JSON.stringify([...ui.repo.rows.values()]); expect(all).not.toMatch(/site\.mp4|photo\.jpg/); expect(JSON.stringify(sessionStorage) + JSON.stringify(localStorage)).not.toMatch(/mp4|photo\.jpg/);
    const s = await ui.client.storage(); expect(s.assets).toBe(1);
  });
  it('T16 temporary video ends on hide, on leaving the page, and cannot be saved', async () => {
    const ui = await open(); await ui.go('video'); const before = await ui.client.storage(); await ui.files('video', [file(fx('v.mp4'), 'site.mp4', 'video/mp4')]); expect(document.querySelector('video')).toBeTruthy(); expect([...document.querySelectorAll('button')].map((b) => b.textContent)).not.toContain('Save'); const n = urls.size; expect(n).toBeGreaterThan(0);
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); await act(async () => { document.dispatchEvent(new Event('visibilitychange')); }); await ui.settle(); expect(tempVideo.file()).toBeNull(); expect(document.querySelector('video')).toBeNull(); expect(urls.size).toBe(n - 1); await ui.see('The video was removed.');
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); await ui.files('video', [file(fx('v.webm'), 'b.webm', 'video/webm')]); expect(tempVideo.file()).toBeTruthy(); await ui.go('home'); expect(tempVideo.file()).toBeNull(); expect((await ui.client.storage()).assets).toBe(before.assets); expect(JSON.stringify([...ui.repo.rows.values()])).not.toContain('site.mp4');
  });
  it('T06 batch delete shows true counts and keeps protected items', async () => {
    const ui = await open(); await act(async () => { const { addTextClip } = await import('../src/domain/ops'); const x = ui.repo.tx(); const l = ['red tile', 'red paint', 'blue tile'].map((s) => addTextClip(x, s)); await x.commit(); const y = ui.repo.tx(); y.update('clip', l[0]!.id, { protected: true }); await y.commit(); });
    await ui.go('inbox'); const s = document.querySelector<HTMLInputElement>('input[type=search]')!; await act(async () => { fireEvent.change(s, { target: { value: 'red' } }); }); await ui.click('Select all'); await ui.see('2 of 2 selected'); await ui.click('Move to Trash'); await ui.see('Move 1 items to Trash?'); await ui.see('1 protected items will stay.'); await ui.click('Move to Trash');
    expect(ui.repo.list('clip').map((c) => c.d.text).sort()).toEqual(['blue tile', 'red tile']); await ui.go('trash'); await ui.see('red paint'); const box = [...document.querySelectorAll<HTMLInputElement>('input[type=checkbox]')][0]!; await act(async () => { fireEvent.click(box); }); await ui.click(/Restore/); expect(ui.repo.list('clip')).toHaveLength(3);
  });
});
describe('conflicts and updates', () => {
  it('T13 a stale save keeps both texts and asks', async () => {
    const ui = await open(); let id = ''; await act(async () => { const { addTextClip } = await import('../src/domain/ops'); const x = ui.repo.tx(); id = addTextClip(x, 'first').id; await x.commit(); }); await ui.go(`clip/${id}`); await ui.click('Edit'); await ui.fill('Text', 'mine');
    await act(async () => { const x = ui.repo.tx(); x.update('clip', id, { text: 'other window' }); await x.commit(); }); await ui.click('Save'); await ui.see('This was changed in another window.'); expect(ui.repo.get('clip', id)!.d.text).toBe('other window'); await ui.click('Compare'); await ui.see('other window'); await ui.click('Save a copy'); expect(ui.repo.list('clip').map((c) => c.d.text).sort()).toEqual(['mine', 'other window']);
  });
  it('T23 an unsaved edit survives a reload and holds back an update', async () => {
    const ui = await open(); let id = ''; await act(async () => { const { addTextClip } = await import('../src/domain/ops'); const x = ui.repo.tx(); id = addTextClip(x, 'first').id; await x.commit(); }); await ui.go(`clip/${id}`); await ui.click('Edit'); await ui.fill('Text', 'not saved yet'); expect(drafts.has()).toBe(true); const ev = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(ev); expect(ev.defaultPrevented).toBe(true);
    await ui.reload(); await ui.click('Edit'); expect(ui.field('Text').value).toBe('not saved yet'); await ui.click('Save'); expect(ui.repo.get('clip', id)!.d.text).toBe('not saved yet'); expect(drafts.has()).toBe(false);
  });
});
describe('annotation', () => {
  it('T08 marks stay on their place when rotated, and the original is untouched', async () => {
    const ui = await open(); const { addFileClip } = await import('../src/domain/ops'); const { admitFiles } = await import('../src/media/admit'); const bytes = fx('plain.jpg'); const a = (await admitFiles([file(bytes, 'wall.jpg')], fakeCodec)).admitted[0]!; let id = ''; await act(async () => { const x = ui.repo.tx(); id = addFileClip(x, a).id; await x.commit(); });
    await ui.go(`annotate/${id}`); const svg = document.querySelector<SVGSVGElement>('[data-testid=canvas]')!; const { width: W, height: H } = ui.repo.get('clip', id)!.d as { width: number; height: number }; svg.getBoundingClientRect = () => { const [, , w, h] = svg.getAttribute('viewBox')!.split(' ').map(Number); return { left: 0, top: 0, width: w, height: h, right: w, bottom: h, x: 0, y: 0 } as DOMRect; };
    const drag = async (p: [number, number], q: [number, number]) => { const f = (t: string, [x, y]: [number, number]) => { const e = new MouseEvent(t, { bubbles: true, clientX: x, clientY: y, button: 0 }); Object.defineProperty(e, 'pointerId', { value: 1 }); svg.dispatchEvent(e); }; await act(async () => { f('pointerdown', p); }); await act(async () => { f('pointermove', q); }); await act(async () => { f('pointerup', q); }); };
    await drag([10, 10], [60, 40]); await ui.click('Rotate'); await drag([5, 20], [50, 90]); await ui.click('Save marks'); const ann = ui.repo.list('annotation')[0]!; expect(ann.d.shapes[0]!.pts).toEqual([[10, 10], [60, 40]]); expect(ann.d.rotation).toBe(90);
    const near = (p: number[], q: number[]) => p.forEach((v, i) => expect(v).toBeCloseTo(q[i]!, 0)); await ui.click('Save flattened copy'); await ui.see('Saved as a new photo'); const f = flattened.at(-1)!; expect(f.rotation).toBe(90); near(f.pts[2]!, [5, 20]); near(f.pts[3]!, [50, 90]); near(f.pts[0]!, [H - 10, 10]); expect(W).toBeGreaterThan(0);
    const orig = await ui.repo.asset(a.digest); expect(await sha256(orig!.bytes)).toBe(await sha256(a.bytes)); expect(ui.repo.list('clip')).toHaveLength(2);
    const x = [...document.querySelectorAll('[data-testid=canvas] g[transform]')][0]!; expect(x.getAttribute('transform')).toContain('90');
  });
});
