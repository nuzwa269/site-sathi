import { describe, expect, it } from 'vitest';
import { makeEngine } from './env';
import { directClient } from '../src/storage/client';
import { Repo } from '../src/domain/repo';
import type { Employee, Mark, PayTerm, Row, WagePay } from '../src/core/schema';
import { addEmployee, attendanceId, countsAsPaid, daysIn, employedOn, halvesText, marksOf, payEmployee, removePay, saveEmployee, savePay, setMark, shiftMonth, summary, summaryOf, termOn, wagePaysOf } from '../src/domain/staff';
import { purge, purgePlan, reverse } from '../src/domain/ops';
import { addDays, localDate } from '../src/core/text';
import { isId } from '../src/core/id';
import { openBackup } from '../src/backup/file';
import { moneySummary } from '../src/domain/commerce';

const daily = (rate: number, from = ''): PayTerm => ({ from, basis: 'daily', rate, cut: true });
const monthly = (rate: number, cut: boolean, from = ''): PayTerm => ({ from, basis: 'monthly', rate, cut });
const emp = (o: Partial<Employee> = {}): Employee => ({ name: 'A', work: '', phone: '', from: '2026-11-01', currency: 'PKR', pay: [daily(150000)], note: '', ...o });
const marks = (o: Record<string, Mark>) => new Map(Object.entries(o).map(([date, mark]) => [date, { d: { employeeId: 'x', date, mark, note: '' } }]));
const span = (from: string, n: number, mark: Mark) => Object.fromEntries(Array.from({ length: n }, (_, i) => [addDays(from, i), mark]));
const pay = (date: string, amount: number, o: Partial<WagePay> = {}) => ({ d: { employeeId: 'x', amount, currency: 'PKR', date, method: '', note: '', ...o } }) as Row<'wagePay'>;

describe('dates', () => {
  it('months, leap years and the turn of the year', () => { expect(['2026-02', '2028-02', '2026-11', '2026-12', '2100-02'].map(daysIn)).toEqual([28, 29, 30, 31, 28]); expect([shiftMonth('2026-12', 1), shiftMonth('2026-01', -1)]).toEqual(['2027-01', '2025-12']); });
  it('the first and the last day both count', () => { const e = emp({ from: '2026-11-03', to: '2026-11-05' }); expect(['2026-11-02', '2026-11-03', '2026-11-05', '2026-11-06'].map((d) => employedOn(e, d))).toEqual([false, true, true, false]); });
  it('half days are written plainly', () => expect([0, 1, 2, 33].map(halvesText)).toEqual(['0', '0.5', '1', '16.5']));
});
describe('daily pay', () => {
  it('20 days, 3 half days and 2 absent days at 1,500', () => {
    const s = summary(emp(), marks({ ...span('2026-11-01', 20, 'present'), ...span('2026-11-21', 3, 'half'), ...span('2026-11-24', 2, 'absent') }), [pay('2026-11-15', 1000000), pay('2026-12-02', 500000)], '2026-11-30');
    expect(s).toMatchObject({ present: 20, half: 3, absent: 2, open: 5, earned: 3225000, paid: 1500000, balance: 1725000, outside: 0 }); expect(s.months.map((m) => [m.month, m.earned, m.paid])).toEqual([['2026-12', 0, 500000], ['2026-11', 3225000, 1000000]]);
  });
  it('a day without a mark is not paid, and an odd rate rounds half up once', () => { expect(summary(emp(), marks({}), [], '2026-11-30')).toMatchObject({ earned: 0, open: 30 }); expect(summary(emp({ pay: [daily(3)] }), marks({ '2026-11-01': 'half' }), [], '2026-11-01').earned).toBe(2); });
});
describe('monthly salary', () => {
  it('a full month is the full salary in every length of month', () => { for (const m of ['2026-02', '2028-02', '2026-11', '2026-12']) expect(summary(emp({ from: `${m}-01`, to: `${m}-${daysIn(m)}`, pay: [monthly(3000001, true)] }), marks({}), [], '2030-01-01').earned).toBe(3000001); });
  it('absent days are taken off, or not, as chosen', () => {
    const m = marks({ '2026-11-02': 'absent', '2026-11-03': 'absent', '2026-11-04': 'half', '2026-11-05': 'present' }); // 27.5 of 30 days
    const cut = summary(emp({ pay: [monthly(3000000, true)] }), m, [], '2026-11-30'); expect(cut.earned).toBe(2750000); expect(cut.months[0]!.parts[0]).toMatchObject({ halves: 55, length: 30 });
    expect(summary(emp({ pay: [monthly(3000000, false)] }), m, [], '2026-11-30')).toMatchObject({ earned: 3000000, absent: 2, half: 1 });
  });
  it('someone who joins or leaves in a month gets the days of that month', () => { expect(summary(emp({ from: '2026-11-16', to: '2026-12-10', pay: [monthly(3100000, true)] }), marks({}), [], '2026-12-31').months.map((m) => [m.month, m.days, m.earned])).toEqual([['2026-12', 10, 1000000], ['2026-11', 15, 1550000]]); });
  it('this month grows until today and not beyond', () => { const e = emp({ from: '2026-12-01', pay: [monthly(3100000, true)] }); expect(summary(e, marks({}), [], '2026-12-25').earned).toBe(2500000); expect(summary({ ...e, to: '2027-03-01' }, marks({}), [], '2026-12-25').earned).toBe(2500000); expect(summary({ ...e, from: '2027-01-01' }, marks({}), [], '2026-12-25')).toMatchObject({ earned: 0, months: [] }); });
});
describe('a change of pay', () => {
  it('counts from its day on and leaves the days before alone', () => {
    const e = emp({ pay: [daily(100000), daily(200000, '2026-11-11'), monthly(3000000, true, '2026-11-21')] }); expect(['2026-10-01', '2026-11-10', '2026-11-11', '2026-11-21'].map((d) => termOn(e.pay, d).rate)).toEqual([100000, 100000, 200000, 3000000]);
    const s = summary(e, marks(span('2026-11-01', 30, 'present')), [], '2026-11-30'); expect(s.months[0]!.parts.map((p) => p.amount)).toEqual([1000000, 2000000, 1000000]); expect(s.earned).toBe(4000000);
  });
});
it('advances, reversed payments and marks outside the dates', () => {
  const s = summary(emp({ from: '2026-11-10' }), marks({ '2026-11-09': 'present', '2026-11-10': 'present' }), [pay('2026-10-20', 500000), pay('2026-11-11', 70000, { reversedBy: 'r' }), pay('2026-11-12', 70000, { reversalOf: 'o' })], '2026-11-12');
  expect(s).toMatchObject({ earned: 150000, paid: 500000, balance: -350000, outside: 1 }); expect(s.months.map((m) => m.month)).toEqual(['2026-11', '2026-10']); expect(countsAsPaid(pay('2026-11-12', 1))).toBe(true);
});

describe.each(['sqlite', 'idb'] as const)('stored in %s', (ad) => {
  async function start() { const x = await makeEngine(ad); const repo = new Repo(directClient(x.engine)); await repo.load(); const go = async <T>(f: (t: ReturnType<Repo['tx']>) => T) => { const t = repo.tx(); const r = f(t); await t.commit(); return r; }; return { ...x, repo, go }; }
  const today = localDate(), from = addDays(today, -9); const person = (name: string) => ({ name, work: 'mason', phone: '', from, currency: 'PKR', note: '', pay: daily(150000) });
  it('one day has one record: mark, change, take away, mark again', async () => {
    const { repo, go } = await start(); const e = await go((t) => addEmployee(t, person('Akram'))); expect(isId(attendanceId(e.id, today))).toBe(true); expect(e.d.pay[0]!.from).toBe(from);
    await go((t) => setMark(repo, t, e.id, today, 'present', 'plaster')); await go((t) => setMark(repo, t, e.id, today, 'half')); expect(repo.list('attendance')).toHaveLength(1); expect(marksOf(repo, e.id).get(today)!.d).toMatchObject({ mark: 'half', note: 'plaster' }); expect(summaryOf(repo, e).earned).toBe(75000);
    await go((t) => setMark(repo, t, e.id, today, null)); expect(summaryOf(repo, e)).toMatchObject({ earned: 0, open: 10 }); await go((t) => setMark(repo, t, e.id, today, null)); await go((t) => setMark(repo, t, e.id, today, 'absent')); expect(marksOf(repo, e.id).get(today)!.d).toMatchObject({ mark: 'absent', note: '' }); expect(repo.list('attendance')).toHaveLength(1);
  });
  it('refuses what cannot be right', async () => {
    const { repo, go } = await start(); const e = await go((t) => addEmployee(t, person('Akram'))); const no = (f: Parameters<typeof go>[0], code: string) => expect(go(f)).rejects.toMatchObject({ code });
    await no((t) => setMark(repo, t, e.id, addDays(today, 1), 'present'), 'dayNotCome'); await no((t) => setMark(repo, t, e.id, addDays(from, -1), 'present'), 'notEmployedThen'); await no((t) => payEmployee(t, e.id, { amount: 0, date: today, method: '', note: '' }), 'badAmount'); await no((t) => payEmployee(t, e.id, { amount: NaN, date: today, method: '', note: '' }), 'badAmount'); await no((t) => payEmployee(t, e.id, { amount: 5, date: addDays(today, 1), method: '', note: '' }), 'dayNotCome');
    await no((t) => addEmployee(t, { ...person('B'), to: addDays(from, -1) }), 'lastBeforeFirst'); await no((t) => addEmployee(t, { ...person('B'), from: '0026-01-01' }), 'badDate'); await no((t) => addEmployee(t, { ...person('B'), pay: daily(0) }), 'badAmount'); await no((t) => savePay(t, e.id, daily(5, from), null), 'payFromLater'); await no((t) => removePay(t, e.id, 0), 'payFromLater'); expect(repo.list('employee')).toHaveLength(1);
  });
  it('pay can be raised, corrected and removed', async () => {
    const { repo, go } = await start(); const e = await go((t) => addEmployee(t, person('Akram'))), cur = () => repo.get('employee', e.id)!; const d = addDays(today, -4); await go((t) => { for (let i = 0; i < 10; i++) setMark(repo, t, e.id, addDays(from, i), 'present'); }); expect(summaryOf(repo, cur()).earned).toBe(1500000);
    await go((t) => savePay(t, e.id, daily(200000, d), null)); expect(summaryOf(repo, cur()).earned).toBe(5 * 150000 + 5 * 200000); await go((t) => savePay(t, e.id, daily(250000, d), null)); expect(cur().d.pay).toHaveLength(2); await go((t) => savePay(t, e.id, daily(160000, addDays(today, -1)), 1)); expect(summaryOf(repo, cur()).earned).toBe(8 * 150000 + 2 * 160000); await go((t) => savePay(t, e.id, daily(100000), 0)); expect(summaryOf(repo, cur()).earned).toBe(8 * 100000 + 2 * 160000); await go((t) => removePay(t, e.id, 1)); expect(summaryOf(repo, cur()).earned).toBe(1000000);
    await go((t) => saveEmployee(t, e.id, { name: 'Akram', work: '', phone: '', from: addDays(from, 5), to: undefined, note: '' })); expect(summaryOf(repo, cur())).toMatchObject({ earned: 500000, outside: 5 });
  });
  it('a payment is corrected by a reversal, and never touches a project', async () => {
    const { repo, go } = await start(); const p = await go((t) => t.create('project', { number: 'P-1', title: 'H', trade: 'mixed', status: 'active', site: '', currency: 'PKR' })); const e = await go((t) => addEmployee(t, person('Akram'))); const w = await go((t) => payEmployee(t, e.id, { amount: 100000, date: today, method: 'cash', note: '' })); expect(summaryOf(repo, e).paid).toBe(100000); await expect(go((t) => t.update('wagePay', w.id, { amount: 5 }))).rejects.toMatchObject({ code: 'immutable' });
    await go((t) => reverse(repo, t, 'wagePay', w.id, 'wrong')); expect(summaryOf(repo, e).paid).toBe(0); expect(wagePaysOf(repo, e.id)).toHaveLength(2); await expect(go((t) => reverse(repo, t, 'wagePay', w.id, 'again'))).rejects.toMatchObject({ code: 'alreadyReversed' }); expect(moneySummary(repo, p.id)).toMatchObject({ costs: 0, cashPaid: 0 });
  });
  it('a backup carries employees to another device; a project file never does; a repeated merge adds nothing', async () => {
    const { repo, go, engine } = await start(); const p = await go((t) => t.create('project', { number: 'P-1', title: 'H', trade: 'mixed', status: 'active', site: '', currency: 'PKR' })); const plain = await engine.exportFile({ kind: 'full' }); expect(plain.manifest.schemaVersion).toBe(1);
    const e = await go((t) => addEmployee(t, person('محمد اکرم'))); await go((t) => { setMark(repo, t, e.id, today, 'present'); setMark(repo, t, e.id, from, 'half'); payEmployee(t, e.id, { amount: 50000, date: today, method: '', note: '' }); }); const want = summaryOf(repo, e);
    const one = await engine.exportFile({ kind: 'project', projectId: p.id }); expect(one.manifest.schemaVersion).toBe(1); expect(Object.keys((await openBackup(one.blob)).manifest.counts)).toEqual(['project']); const { blob, manifest } = await engine.exportFile({ kind: 'full' }); expect(manifest).toMatchObject({ schemaVersion: 2, counts: { employee: 1, attendance: 2, wagePay: 1 } });
    const y = await makeEngine(ad === 'idb' ? 'sqlite' : 'idb'); const old = await y.engine.inspect(plain.blob); await y.engine.restore(old.token); let pv = await y.engine.inspect(blob); expect(pv.plan!.add).toHaveLength(4); await y.engine.merge(pv.token, {}, {}); pv = await y.engine.inspect(blob); expect(pv.plan!).toMatchObject({ add: [], conflicts: [] }); const r2 = new Repo(directClient(y.engine)); await r2.load(); expect(summaryOf(r2, r2.get('employee', e.id)!)).toEqual(want);
    const z = await makeEngine(ad); const full = await z.engine.inspect(blob); await z.engine.restore(full.token); const r3 = new Repo(directClient(z.engine)); await r3.load(); expect(summaryOf(r3, r3.get('employee', e.id)!)).toEqual(want); expect(await z.engine.check()).toEqual([]);
  });
  it('the same day marked on two devices stays one day', async () => {
    const a = await start(); const e = await a.go((t) => addEmployee(t, person('Akram'))); const f0 = await a.engine.exportFile({ kind: 'full' }); const b = await makeEngine('idb'); await b.engine.restore((await b.engine.inspect(f0.blob)).token); const rb = new Repo(directClient(b.engine)); await rb.load(); const t = rb.tx(); setMark(rb, t, e.id, today, 'half'); await t.commit(); await a.go((x) => setMark(a.repo, x, e.id, today, 'present'));
    const pv = await a.engine.inspect((await b.engine.exportFile({ kind: 'full' })).blob); expect(pv.plan!.conflicts).toMatchObject([{ type: 'attendance', allowBoth: false }]); await a.engine.merge(pv.token, { [pv.plan!.conflicts[0]!.id]: 'incoming' }, {}); await a.repo.load(); expect(summaryOf(a.repo, e)).toMatchObject({ present: 0, half: 1, earned: 75000 });
  });
  it('trash keeps everything together; deleting for good takes the attendance and payments along', async () => {
    const { repo, go, engine } = await start(); const e = await go((t) => addEmployee(t, person('Akram'))), k = await go((t) => addEmployee(t, person('Kept'))); await go((t) => { setMark(repo, t, e.id, today, 'present'); setMark(repo, t, k.id, today, 'present'); payEmployee(t, e.id, { amount: 5, date: today, method: '', note: '' }); });
    await go((t) => t.trash(e.id)); expect(repo.list('employee')).toHaveLength(1); await go((t) => t.restore(e.id)); expect(summaryOf(repo, repo.get('employee', e.id)!)).toMatchObject({ present: 1, paid: 5 }); await go((t) => t.trash(e.id)); expect(purgePlan(repo, [e.id])).toMatchObject({ blockers: [] }); expect(await go((t) => purge(repo, t, [e.id]))).toBe(3); expect(repo.list('attendance')).toHaveLength(1); expect(repo.list('wagePay')).toHaveLength(0); expect(await engine.check()).toEqual([]);
  });
});
