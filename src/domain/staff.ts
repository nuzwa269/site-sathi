import type { Attendance, Employee, Mark, PayTerm, Row, WagePay } from '../core/schema';
import { mul, rat } from '../core/rational';
import { roundMinor } from '../core/money';
import { localDate } from '../core/text';
import { type Repo, RuleError, type Tx } from './repo';

/* ---------- dates ---------- */
export const monthOf = (d: string) => d.slice(0, 7);
export const daysIn = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();
export const shiftMonth = (m: string, n: number) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 7);
const EARLIEST = '1970-01-01';
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && s >= EARLIEST && s <= '2999-12-31';
/** Works there on this day. The last day counts. */
export const employedOn = (e: Employee, d: string) => e.from <= d && (!e.to || d <= e.to);
export const hasLeft = (e: Employee, today = localDate()) => !!e.to && e.to < today;

/* ---------- lookup ---------- */
interface Entry { marks: Map<string, Row<'attendance'>>; pays: Row<'wagePay'>[]; sum?: { day: string; s: Summary } }
let index: { v: number; repo: Repo; m: Map<string, Entry> } | null = null;
/** Attendance and payments by employee, read once per change. */
function entries(repo: Repo, id: string): Entry {
  if (!index || index.v !== repo.version || index.repo !== repo) {
    const m = new Map<string, Entry>();
    const at = (k: string) => { let e = m.get(k); if (!e) m.set(k, (e = { marks: new Map(), pays: [] })); return e; };
    for (const r of repo.list('attendance')) at(r.d.employeeId).marks.set(r.d.date, r);
    for (const r of repo.list('wagePay')) at(r.d.employeeId).pays.push(r);
    index = { v: repo.version, repo, m };
  }
  let e = index.m.get(id); if (!e) index.m.set(id, (e = { marks: new Map(), pays: [] })); return e;
}
export const marksOf = (repo: Repo, id: string) => entries(repo, id).marks;
export const wagePaysOf = (repo: Repo, id: string) => entries(repo, id).pays.slice().sort((a, b) => (a.d.date === b.d.date ? (a.createdAt < b.createdAt ? 1 : -1) : a.d.date < b.d.date ? 1 : -1));
export const countsAsPaid = (p: Row<'wagePay'>) => !p.d.reversedBy && !p.d.reversalOf;

/* ---------- the sum ---------- */
/** One stretch of a month with the same pay. Half days are counted in halves, so that nothing is rounded before the money. */
export interface Part { term: PayTerm; days: number; length: number; halves: number; amount: number }
export interface MonthLine { month: string; days: number; present: number; half: number; absent: number; open: number; parts: Part[]; earned: number; paid: number }
export interface Summary { months: MonthLine[]; present: number; half: number; absent: number; open: number; earned: number; paid: number; balance: number; /** marks on days outside the employment dates; they are not counted */ outside: number }
export const halvesText = (h: number) => (h % 2 ? `${(h - 1) / 2}.5` : `${h / 2}`);
export const termOn = (pay: PayTerm[], d: string): PayTerm => { let t = pay[0]!; for (const x of pay.slice(1)) if (x.from <= d) t = x; return t; };

/**
 * Daily pay: days worked × rate, a half day is half, a day without a mark is not paid.
 * Monthly pay: salary × paid days ÷ days of that month. A day without a mark is paid (a weekly holiday needs no mark);
 * absent days are taken off only when this was chosen for the employee. Days are counted up to today or the last day.
 */
export function summary(e: Employee, marks: ReadonlyMap<string, Pick<Row<'attendance'>, 'd'>>, pays: readonly Row<'wagePay'>[], today = localDate()): Summary {
  const end = e.to && e.to < today ? e.to : today; const months = new Map<string, MonthLine>(); let inside = 0;
  const line = (m: string) => { let l = months.get(m); if (!l) months.set(m, (l = { month: m, days: 0, present: 0, half: 0, absent: 0, open: 0, parts: [], earned: 0, paid: 0 })); return l; };
  for (let m = monthOf(e.from); m <= monthOf(end); m = shiftMonth(m, 1)) for (let i = m === monthOf(e.from) ? Number(e.from.slice(8)) : 1, n = daysIn(m); i <= n; i++) {
    const d = `${m}-${i < 10 ? '0' : ''}${i}`; if (d > end) break;
    const l = line(m), term = termOn(e.pay, d), mark = marks.get(d)?.d.mark; let p = l.parts[l.parts.length - 1];
    if (!p || p.term !== term) l.parts.push((p = { term, days: 0, length: n, halves: 0, amount: 0 }));
    l.days++; p.days++; if (mark) { l[mark]++; inside++; } else l.open++;
    p.halves += term.basis === 'daily' ? (mark === 'present' ? 2 : mark === 'half' ? 1 : 0) : term.cut ? (mark === 'absent' ? 0 : mark === 'half' ? 1 : 2) : 2;
  }
  for (const l of months.values()) for (const p of l.parts) { p.amount = roundMinor(mul(rat(p.term.rate), rat(p.halves, p.term.basis === 'daily' ? 2 : 2 * p.length))); l.earned += p.amount; }
  for (const p of pays) if (countsAsPaid(p)) line(monthOf(p.d.date)).paid += p.d.amount;
  const list = [...months.values()].sort((a, b) => (a.month < b.month ? 1 : -1)); const s = (k: 'present' | 'half' | 'absent' | 'open' | 'earned' | 'paid') => list.reduce((n, l) => n + l[k], 0);
  const earned = s('earned'), paid = s('paid');
  return { months: list, present: s('present'), half: s('half'), absent: s('absent'), open: s('open'), earned, paid, balance: earned - paid, outside: marks.size - inside };
}
/** Worked out once per change and day, so that typing in the search field does not add everything up again. */
export function summaryOf(repo: Repo, r: Row<'employee'>, today = localDate()): Summary { const x = entries(repo, r.id); if (repo.get('employee', r.id) !== r) return summary(r.d, x.marks, x.pays, today); if (x.sum?.day !== today) x.sum = { day: today, s: summary(r.d, x.marks, x.pays, today) }; return x.sum.s; }

/* ---------- changes ---------- */
function check(e: Pick<Employee, 'from' | 'to' | 'pay'>) {
  if (!isDate(e.from) || (e.to && !isDate(e.to))) throw new RuleError('badDate');
  if (e.to && e.to < e.from) throw new RuleError('lastBeforeFirst');
  for (const p of e.pay) if (!Number.isSafeInteger(p.rate) || p.rate <= 0) throw new RuleError('badAmount');
}
export function addEmployee(tx: Tx, d: Omit<Employee, 'pay'> & { pay: PayTerm }): Row<'employee'> { const e = { ...d, pay: [{ ...d.pay, from: d.from }] }; check(e); return tx.create('employee', e); }
export function saveEmployee(tx: Tx, id: string, patch: Pick<Employee, 'name' | 'work' | 'phone' | 'from' | 'to' | 'note'>, base?: number) { check({ ...patch, pay: tx.read('employee', id).d.pay }); return tx.update('employee', id, patch, base); }
/** Corrects one entry (`at` is its place in the list) or adds pay that counts from a later day. Earlier days keep the pay they had. */
export function savePay(tx: Tx, id: string, term: PayTerm, at: number | null, base?: number) {
  const e = tx.read('employee', id).d; const first = e.pay[0]!, later = e.pay.slice(1); let pay: PayTerm[];
  if (at === 0) pay = [{ ...term, from: first.from }, ...later];
  else {
    if (!isDate(term.from) || term.from <= e.from) throw new RuleError('payFromLater');
    pay = [first, ...[...later.filter((x, i) => i + 1 !== at && x.from !== term.from), term].sort((a, b) => (a.from < b.from ? -1 : 1))];
  }
  check({ ...e, pay }); return tx.update('employee', id, { pay }, base);
}
export function removePay(tx: Tx, id: string, at: number) { if (at === 0) throw new RuleError('payFromLater'); return tx.update('employee', id, { pay: tx.read('employee', id).d.pay.filter((_, i) => i !== at) }); }
/** Same employee and day, same id, on every device. */
export const attendanceId = (employeeId: string, date: string) => `att_${date.replace(/-/g, '')}${employeeId.slice(4, 16)}`;
/** Sets, changes or (with null) takes away the mark of one day. */
export function setMark(repo: Repo, tx: Tx, employeeId: string, date: string, mark: Mark | null, note?: string) {
  const e = tx.read('employee', employeeId).d; const id = attendanceId(employeeId, date), cur = repo.get('attendance', id);
  if (mark === null) { tx.trash(id); return; }
  if (!isDate(date)) throw new RuleError('badDate'); if (date > localDate()) throw new RuleError('dayNotCome'); if (!employedOn(e, date)) throw new RuleError('notEmployedThen');
  const d: Attendance = { employeeId, date, mark, note: note ?? (cur && !cur.deletedAt ? cur.d.note : '') };
  if (!cur) { tx.create('attendance', d, id); return; }
  if (cur.deletedAt) tx.restore(id); tx.update('attendance', id, d);
}
export function payEmployee(tx: Tx, employeeId: string, d: Pick<WagePay, 'amount' | 'date' | 'method' | 'note'>) {
  const e = tx.read('employee', employeeId).d; if (!Number.isSafeInteger(d.amount) || d.amount <= 0) throw new RuleError('badAmount');
  if (!isDate(d.date)) throw new RuleError('badDate'); if (d.date > localDate()) throw new RuleError('dayNotCome');
  return tx.create('wagePay', { employeeId, currency: e.currency, amount: d.amount, date: d.date, method: d.method, note: d.note });
}
