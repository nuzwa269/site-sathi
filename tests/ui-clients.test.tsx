// @vitest-environment jsdom
import { screen as env } from './domsetup';
import { act, cleanup, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { addRoom, newProject, open, type Ui } from './ui';
import { fonts } from './ui';
import { leftovers, problems } from './look';
import { rich } from './rich';
import { zonePath } from '../src/domain/ops';
import { orderDoc } from '../src/docs/build';
import { unsupported } from '../src/docs/pdf';
afterEach(() => { cleanup(); env.wide = false; sessionStorage.clear(); });
const urdu = (ui: Ui) => act(async () => { const x = ui.repo.tx(); x.settings({ lang: 'ur' }); await x.commit(); }); const client = (ui: Ui, name: string) => ui.repo.list('party').find((p) => p.d.name === name)!; const dialogs = () => document.querySelectorAll('[role=dialog]').length;

describe('adding a client', () => {
  it('from the project form: chosen at once, and nothing typed is lost', async () => {
    const ui = await open(); await ui.go('projects'); await ui.click('New project'); await ui.fill('Project title', 'TEST House'); await ui.fill('Site address', 'TEST Street 1'); await ui.click('New client'); expect(dialogs()).toBe(2); expect(document.querySelector('form form')).toBeNull(); await ui.fill('Name', 'TEST Client A'); await ui.fill('Phone', '+92 300 0000000'); await ui.click('Save');
    expect(dialogs()).toBe(1); expect(ui.field('Project title').value).toBe('TEST House'); expect(ui.field('Site address').value).toBe('TEST Street 1'); const c = client(ui, 'TEST Client A'); expect(c.d.roles).toEqual(['client']); expect(ui.field('Client').value).toBe(c.id); await ui.click('Save'); await ui.see('TEST House');
    expect(ui.repo.list('project')).toHaveLength(1); expect(ui.repo.list('project')[0]!.d).toMatchObject({ clientId: c.id, site: 'TEST Street 1' }); await ui.reload('projects'); await ui.see('TEST Client A'); ui.close();
  });
  it('cancelled, closed with Escape or left half typed: the project form stays as it was', async () => {
    const ui = await open(); await ui.go('projects'); await ui.click('New project'); await ui.fill('Project title', 'TEST Kept'); await ui.click('New client'); await ui.click('Cancel'); expect(dialogs()).toBe(1); await ui.click('New client'); await act(async () => { fireEvent.keyDown(ui.top(), { key: 'Escape' }); }); await ui.settle(); expect(dialogs()).toBe(1);
    await ui.click('New client'); await ui.click('Save'); await ui.see('This is needed.'); expect(dialogs()).toBe(2); await ui.fill('Name', 'TEST Half'); await ui.click('Cancel'); await ui.see('Discard the changes?'); await ui.click('Discard'); expect(dialogs()).toBe(1); expect(ui.field('Project title').value).toBe('TEST Kept'); expect(ui.field('Client').value).toBe(''); expect(ui.repo.list('party')).toHaveLength(0); ui.close();
  });
  it('from an existing project, even if the role was unticked', async () => {
    const ui = await open(); const p = await newProject(ui, 'TEST Old'); await ui.go(`project/${p.id}`); await ui.click('Edit'); await ui.click('New client'); await ui.fill('Name', 'TEST Late client'); await ui.check('Client'); await ui.check('Worker'); await ui.click('Save'); const c = client(ui, 'TEST Late client'); expect(c.d.roles).toEqual(['client', 'worker']); await ui.click('Save'); expect(ui.repo.get('project', p.id)!.d.clientId).toBe(c.id); await ui.see('TEST Late client'); ui.close();
  });
  it('from an order: starts with the client of the project, takes another, and prints it', async () => {
    const ui = await open(); await ui.go('projects'); await ui.click('New project'); await ui.fill('Project title', 'TEST P'); await ui.click('New client'); await ui.fill('Name', 'TEST Owner'); await ui.click('Save'); await ui.click('Save'); const p = ui.repo.list('project')[0]!, owner = client(ui, 'TEST Owner');
    await ui.go(`project/${p.id}/orders`); await ui.click('New order'); expect(ui.field('Client').value).toBe(owner.id); await ui.fill('Title', 'TEST Wardrobe'); await ui.click('Save'); const o = ui.repo.list('order')[0]!; expect(o.d.clientId).toBe(owner.id); await ui.go(`order/${o.id}`); await ui.click('Edit'); await ui.click('New client'); await ui.fill('Name', 'TEST Tenant'); await ui.click('Save'); expect(ui.field('Title').value).toBe('TEST Wardrobe'); await ui.click('Save');
    expect(ui.repo.get('order', o.id)!.d.clientId).toBe(client(ui, 'TEST Tenant').id); expect(ui.repo.get('project', p.id)!.d.clientId).toBe(owner.id); expect(JSON.stringify(await orderDoc(ui.repo, o.id, 'en'))).toContain('TEST Tenant'); ui.close();
  });
  it('from a client payment, and a supplier from an expense', async () => {
    const ui = await open(); const p = await newProject(ui, 'TEST M'); await act(async () => { const x = ui.repo.tx(); x.settings({ modules: { ...ui.repo.settings.modules, money: true } }); await x.commit(); }); await ui.go(`project/${p.id}/money`); await ui.click(/Client payment/); await ui.fill('Amount', '500'); await ui.click('New client'); await ui.fill('Name', 'TEST Payer'); await ui.click('Save'); expect(ui.field('Client').value).toBe(client(ui, 'TEST Payer').id); expect(ui.field('Amount').value).toBe('500.00'); await ui.click('Save'); expect(ui.repo.list('txn')[0]!.d.partyId).toBe(client(ui, 'TEST Payer').id);
    await ui.go('materials'); await ui.click('New material'); await ui.fill('Name', 'TEST Ply'); await ui.click('New supplier'); await ui.fill('Name', 'TEST Timber'); await ui.click('Save'); await ui.click('Save'); expect(ui.repo.list('material')[0]!.d.supplierId).toBe(client(ui, 'TEST Timber').id); expect(client(ui, 'TEST Timber').d.roles).toEqual(['supplier']); ui.close();
  });
  it('from Add, and from the page Clients and contacts', async () => {
    const ui = await open(); await ui.click('Add'); await ui.click('New client'); expect(location.search).toBe('?new=client'); await ui.fill('Name', 'TEST From Add'); await ui.click('Save'); await ui.see('TEST From Add'); expect(location.search).toBe(''); expect(dialogs()).toBe(0); await ui.go('more'); await ui.click(/Clients and contacts/); await ui.click('New client'); await ui.fill('Name', 'TEST Second'); await ui.click('Save'); expect(client(ui, 'TEST Second').d.roles).toEqual(['client']); ui.close();
  });
  it.each([['phone', false], ['wide screen', true]])('in Urdu on a %s', async (_n, wide) => {
    env.wide = wide; const ui = await open(); await urdu(ui); if (wide) { await ui.click('کلائنٹ اور رابطے'); await ui.see('نیا رابطہ'); } else { await ui.go('more'); await ui.see('کلائنٹ اور رابطے'); } await ui.go('projects'); await ui.click('نیا پروجیکٹ'); await ui.click('نیا کلائنٹ'); expect(leftovers(document.body)).toEqual([]); expect(problems(document.body)).toEqual([]); await ui.fill('نام', 'احمد'); await ui.click('محفوظ کریں'); expect(ui.field('کلائنٹ').value).toBe(client(ui, 'احمد').id); ui.close();
  });
});
describe('Urdu in a field', () => {
  it('is marked, so that the style gives the tall letters room; Latin text and numbers are not', async () => {
    const ui = await open(); await ui.go('projects'); await ui.click('New project'); const f = (l: string) => ui.field(l).getAttribute('lang'); await ui.fill('Project title', 'TEST'); expect(f('Project title')).toBeNull(); await ui.fill('Project title', 'A1 گھر'); expect(f('Project title')).toBe('ur'); await ui.fill('Project title', 'گھر'); expect(f('Project title')).toBe('ur'); expect(f('Client')).toBeNull(); await ui.click('New client'); await ui.fill('Name', 'گلشن'); await ui.click('Save'); expect(f('Client')).toBe('ur'); await ui.click('Save'); await urdu(ui); await ui.go('projects'); const row = [...document.querySelectorAll('.item bdi')]; expect(row.filter((x) => /گھر|گلشن/.test(x.textContent!)).every((x) => x.getAttribute('lang') === 'ur')).toBe(true); expect(row.some((x) => /گھر/.test(x.textContent!))).toBe(true); await ui.click('نیا پروجیکٹ'); expect(f('کلائنٹ')).toBe('ur'); expect(f('پروجیکٹ کا عنوان')).toBeNull(); ui.close();
  });
});
describe('a room inside a room', () => {
  it('is written with a mark that turns with the text and that the PDF fonts have', async () => {
    const ui = await open(); const p = await newProject(ui, 'TEST R'); await addRoom(ui, p.id, 'گراؤنڈ'); const k = await addRoom(ui, p.id, 'کچن', 'گراؤنڈ'); expect(zonePath(ui.repo, k.id)).toBe('گراؤنڈ › کچن'); let r!: Awaited<ReturnType<typeof rich>>; await act(async () => { r = await rich(ui.repo); }); const o = ui.repo.list('order', r.p.id).find((x) => x.d.zoneId)!; const d = await orderDoc(ui.repo, o.id, 'en'); expect(JSON.stringify(d)).toContain('QX-GROUND › QX-KITCHEN'); expect(unsupported(d, await fonts())).toEqual([]); ui.close();
  });
});
