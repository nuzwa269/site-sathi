import { useState } from 'react';
import { getRoute, go, type Row, useApp, useRoute } from '../ctx';
import { Badge, Btn, DateText, Empty, type FF, Form, Input, Item, Ltr, Money, Section, Sheet, Tabs, U, type Vals } from '../kit';
import { MARK, MONTHS } from '../labels';
import { fmtMoney } from '../../core/money';
import { addDays, localDate, normalize } from '../../core/text';
import type { Employee, Mark, PayTerm } from '../../core/schema';
import { reverse } from '../../domain/ops';
import { addEmployee, daysIn, employedOn, halvesText, hasLeft, marksOf, monthOf, payEmployee, removePay, saveEmployee, savePay, setMark, shiftMonth, summaryOf, termOn, wagePaysOf } from '../../domain/staff';
import { Phone } from './people';

const MARKS: Mark[] = ['present', 'half', 'absent'];
const KIND_OF = { present: 'good', half: 'warn', absent: 'bad' } as const;
const byName = (a: Row<'employee'>, b: Row<'employee'>) => a.d.name.localeCompare(b.d.name);
type App = ReturnType<typeof useApp>;
const monthText = (t: App['t'], m: string) => `${t(MONTHS[Number(m.slice(5, 7)) - 1]!)} ${m.slice(0, 4)}`;

/* ---------- saving marks ---------- */
let queue: Promise<unknown> = Promise.resolve();
/** One after the other, so that quick taps never meet the revision of the tap before. */
function mark(app: App, list: { id: string; date: string; mark: Mark | null; note?: string }[]): Promise<true | undefined> {
  const { repo, run, toast, t } = app;
  const next = queue.then(() => run(async () => { const x = repo.tx(); for (const m of list) setMark(repo, x, m.id, m.date, m.mark, m.note); const undo = await x.commit(); if (list.length > 1) toast(t('{n} marked present', { n: list.length }), undo); return true as const; }));
  queue = next; return next;
}

/* ---------- forms ---------- */
const payFields = (cur: string): FF[] => [
  { k: 'basis', label: 'Kind of pay', type: 'select', options: [{ key: 'daily', label: 'Daily wage' }, { key: 'monthly', label: 'Monthly salary' }], half: true },
  { k: 'rate', label: 'Pay for one day', type: 'money', cur, req: true, half: true, show: (v) => v.basis !== 'monthly' },
  { k: 'rate', label: 'Salary for one month', type: 'money', cur, req: true, half: true, show: (v) => v.basis === 'monthly' },
  { k: 'cut', label: 'Absent days', type: 'select', options: [{ key: 'cut', label: 'Are taken off the salary' }, { key: 'full', label: 'Do not change the salary' }], show: (v) => v.basis === 'monthly' },
];
const payInit = (p?: PayTerm): Vals => ({ basis: p?.basis ?? 'daily', rate: p?.rate ?? null, cut: p && !p.cut ? 'full' : 'cut' });
const toTerm = (v: Vals, from: string): PayTerm => ({ from, basis: v.basis as PayTerm['basis'], rate: Number(v.rate), cut: v.cut !== 'full' });
export function EmployeeForm({ e, onClose }: { e?: Row<'employee'>; onClose: () => void }) {
  const { repo, t } = useApp(); const cur = e?.d.currency ?? repo.settings.currency;
  const fields: FF[] = [
    { k: 'name', label: 'Name', req: true }, { k: 'work', label: 'Work they do', half: true, hint: 'For example mason or carpenter' }, { k: 'phone', label: 'Phone', type: 'tel', half: true },
    { k: 'from', label: 'First day of work', type: 'date', req: true, half: true }, { k: 'to', label: 'Last day of work', type: 'date', half: true, hint: 'Leave this empty while they still work here.' },
    ...(e ? [] : payFields(cur)), { k: 'note', label: 'Note', type: 'area' },
  ];
  const init: Vals = e ? { name: e.d.name, work: e.d.work, phone: e.d.phone, from: e.d.from, to: e.d.to ?? '', note: e.d.note } : { name: '', work: '', phone: '', from: localDate(), to: '', note: '', ...payInit() };
  return <Form title={e ? t('Edit employee') : t('New employee')} draft={`emp${e?.id ?? 'new'}`} base={e} latest={() => (e ? repo.get('employee', e.id) : undefined)} init={init} fields={fields} onClose={onClose} save={async (v, base) => {
    const d = { name: String(v.name).trim(), work: String(v.work ?? '').trim(), phone: String(v.phone ?? '').replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0)), from: String(v.from), to: v.to ? String(v.to) : undefined, note: String(v.note ?? '') };
    const x = repo.tx(); if (e) saveEmployee(x, e.id, d, base); else addEmployee(x, { ...d, currency: cur, pay: toTerm(v, d.from) }); await x.commit();
  }} />;
}
function PayForm({ e, at, onClose }: { e: Row<'employee'>; at: number | null; onClose: () => void }) {
  const { repo, t } = useApp(); const p = at === null ? undefined : e.d.pay[at]; const later = at !== 0;
  return <Form title={at === null ? t('Change the pay') : t('Correct the pay')} draft={`empp${e.id}${at ?? 'new'}`} base={e} latest={() => repo.get('employee', e.id)} init={{ ...payInit(p ?? e.d.pay[e.d.pay.length - 1]), ...(p ? {} : { rate: null }), from: p?.from ?? localDate() }}
    fields={[...(later ? [{ k: 'from', label: 'From this day on', type: 'date', req: true, hint: 'Days before it keep the earlier pay.' } as FF] : []), ...payFields(e.d.currency)]} onClose={onClose} save={async (v, base) => { const x = repo.tx(); savePay(x, e.id, toTerm(v, String(v.from)), at, base); await x.commit(); }} />;
}
function WageForm({ e, balance, onClose }: { e: Row<'employee'>; balance: number; onClose: () => void }) {
  const { repo, t } = useApp(); const cur = e.d.currency;
  return <Form title={t('Pay {x}', { x: e.d.name })} draft={`wag${e.id}`} init={{ amount: null, date: localDate(), method: '', note: '' }} onClose={onClose} fields={[{ k: 'amount', label: 'Amount', type: 'money', cur, req: true, half: true }, { k: 'date', label: 'Date', type: 'date', req: true, half: true }, { k: 'method', label: 'Paid by', half: true, hint: 'For example cash or bank' }, { k: 'note', label: 'Note', half: true }]}
    extra={() => <p className="muted small"><Due v={balance} cur={cur} /></p>} save={async (v) => { const x = repo.tx(); payEmployee(x, e.id, { amount: Number(v.amount), date: String(v.date), method: String(v.method ?? ''), note: String(v.note ?? '') }); await x.commit(); }} />;
}
function DayForm({ e, date, onClose }: { e: Row<'employee'>; date: string; onClose: () => void }) {
  const app = useApp(), { repo, t } = app; const m = marksOf(repo, e.id).get(date)?.d; const [v, setV] = useState<Mark | null>(m?.mark ?? null), [note, setNote] = useState(m?.note ?? '');
  const save = async (x: Mark | null) => { if (await mark(app, [{ id: e.id, date, mark: x, note }])) onClose(); };
  return <Sheet title={t('Attendance on {d}', { d: date })} onClose={onClose} footer={<><Btn kind="pri" disabled={!v} onClick={() => save(v)}>{t('Save')}</Btn>{m && <Btn onClick={() => save(null)}>{t('Take the mark away')}</Btn>}<Btn onClick={onClose}>{t('Cancel')}</Btn></>}>
    <U>{e.d.name}</U><div className="row" role="group" aria-label={t('Attendance')}>{MARKS.map((k) => <Btn key={k} className={`mark ${k}`} pressed={v === k} onClick={() => setV(k)}>{t(MARK[k])}</Btn>)}</div><Input f={{ k: 'n', label: 'Work done that day', hint: 'Optional' }} v={note} on={(x) => setNote(String(x))} /></Sheet>;
}
/** The open amount in words, also when more was given than was earned. */
const Due = ({ v, cur }: { v: number; cur: string }) => { const { t } = useApp(); return <>{v < 0 ? t('Paid in advance') : t('Still to pay')}: <Money v={Math.abs(v)} cur={cur} /></>; };

/* ---------- all employees ---------- */
export function staffToday(app: App) { const { repo } = app, today = localDate(); const l = repo.list('employee').filter((e) => employedOn(e.d, today)); const n = { present: 0, half: 0, absent: 0, open: 0 }; for (const e of l) n[marksOf(repo, e.id).get(today)?.d.mark ?? 'open']++; return { all: repo.list('employee').length, now: l.length, ...n }; }
/** On Home, so that the page is one tap away. */
export function StaffItem() {
  const app = useApp(), { t } = app; const s = staffToday(app);
  return <div className="list"><Item to={s.now ? 'employees/attendance' : 'employees'} title={t('Employees and attendance')} sub={s.all ? t('Today: {a} present, {b} absent, {c} without a mark', { a: s.present + s.half, b: s.absent, c: s.open }) : t('Add your employees, mark their attendance and see what is still to be paid.')} end={s.now ? <Badge k={s.open ? 'warn' : 'good'}>{s.now}</Badge> : undefined} /></div>;
}
export function Employees() {
  const app = useApp(), { t } = app; const r = useRoute(); const [add, setAdd] = useState(r.query.get('new') === '1'); const tab = r.parts[1] === 'attendance' ? 'attendance' : 'list';
  return <div className="stack"><div className="row between"><h2>{t('Employees')}</h2><Btn kind="pri" icon="add" onClick={() => setAdd(true)}>{t('New employee')}</Btn></div>
    <Tabs label={t('Employees')} value={tab} on={(k) => go(k === 'list' ? 'employees' : 'employees/attendance', true)} tabs={[{ key: 'list', label: 'Names and wages' }, { key: 'attendance', label: 'Attendance' }]} />
    <div role="tabpanel">{tab === 'list' ? <StaffList onAdd={() => setAdd(true)} /> : <DayList onAdd={() => setAdd(true)} />}</div>
    {add && <EmployeeForm onClose={() => { setAdd(false); if (getRoute().query.get('new')) go('employees', true); }} />}</div>;
}
const NoStaff = ({ onAdd }: { onAdd: () => void }) => { const { t } = useApp(); return <Empty text={t('No employees yet. Add everyone who works for you, as many as you like.')}><Btn icon="add" onClick={onAdd}>{t('Add the first employee')}</Btn></Empty>; };
function StaffList({ onAdd }: { onAdd: () => void }) {
  const { repo, t } = useApp(); const [q, setQ] = useState(''), [who, setWho] = useState(''); const all = repo.list('employee'), today = localDate(), n = normalize(q); if (!all.length) return <NoStaff onAdd={onAdd} />;
  const sums = new Map(all.map((e) => [e.id, summaryOf(repo, e, today)])); const curs = [...new Set(all.map((e) => e.d.currency))].sort();
  const l = all.filter((e) => repo.matches(e, n) && (!who || hasLeft(e.d, today) === (who === 'left'))).sort((a, b) => Number(hasLeft(a.d, today)) - Number(hasLeft(b.d, today)) || byName(a, b));
  return <div className="stack">{curs.map((c) => { const of = all.filter((e) => e.d.currency === c).map((e) => sums.get(e.id)!); const m = monthOf(today); return <div className="grid2" key={c}><Fig l="Still to pay to all" v={of.reduce((a, s) => a + Math.max(0, s.balance), 0)} cur={c} /><Fig l="Paid this month to all" v={of.reduce((a, s) => a + (s.months.find((x) => x.month === m)?.paid ?? 0), 0)} cur={c} /></div>; })}
    <div className="grid2"><Input f={{ k: 'q', label: 'Search' }} v={q} on={(x) => setQ(String(x))} /><Input f={{ k: 'w', label: 'Show', type: 'select', none: 'All', options: [{ key: 'now', label: 'Working here now' }, { key: 'left', label: 'Left' }] }} v={who} on={(x) => setWho(String(x ?? ''))} /></div>
    {l.length ? <div className="list">{l.map((e) => { const s = sums.get(e.id)!; return <Item key={e.id} to={`employee/${e.id}`} title={<U>{e.d.name}</U>} sub={<>{e.d.work && <><U>{e.d.work}</U><br /></>}{t('Worked {a} days, absent {b}', { a: halvesText(s.present * 2 + s.half), b: halvesText(s.absent * 2 + s.half) })}</>} end={<span className="due"><span className="small">{s.balance < 0 ? t('Paid in advance') : t('Still to pay')}</span><b><Money v={Math.abs(s.balance)} cur={e.d.currency} /></b>{hasLeft(e.d, today) && <Badge>{t('Left')}</Badge>}</span>} />; })}</div> : <Empty text={t('Nothing matches. Try fewer words or clear the filters.')} />}
    <p className="muted small">{t('Wages are kept here only. They are not added to the costs of a project, so nothing is counted twice.')}</p></div>;
}
const Fig = ({ l, v, cur, hint, k = '' }: { l: string; v: number; cur: string; hint?: string; k?: string }) => { const { t } = useApp(); return <div className={`card ${k}`}><span className="small">{t(l)}</span><br /><b><Money v={v} cur={cur} /></b>{hint && <span className="muted small" style={{ display: 'block' }}>{t(hint)}</span>}</div>; };
/** Everyone on one day: the page for the morning round. */
function DayList({ onAdd }: { onAdd: () => void }) {
  const app = useApp(), { repo, t } = app; const today = localDate(); const [day, setDay] = useState(today); const ok = /^\d{4}-\d{2}-\d{2}$/.test(day) && day <= today; const l = ok ? repo.list('employee').filter((e) => employedOn(e.d, day)).sort(byName) : []; const of = (e: Row<'employee'>) => marksOf(repo, e.id).get(day)?.d.mark; const open = l.filter((e) => !of(e));
  if (!repo.list('employee').length) return <NoStaff onAdd={onAdd} />;
  return <div className="stack"><div className="row nowrap dayrow"><Btn className="backbtn" icon="back" label={t('Day before')} disabled={!ok} onClick={() => setDay(addDays(day, -1))} /><div className="grow"><Input f={{ k: 'd', label: 'Day', type: 'date' }} v={day} on={(x) => setDay(String(x))} /></div><Btn className="nextbtn" icon="back" label={t('Day after')} disabled={!ok || day >= today} onClick={() => setDay(addDays(day, 1))} /></div>
    {!ok ? <Empty text={t('Choose today or an earlier day.')} /> : !l.length ? <Empty text={t('Nobody worked here on this day.')} /> : <>{open.length > 1 && <Btn onClick={() => mark(app, open.map((e) => ({ id: e.id, date: day, mark: 'present' })))}>{t('Mark the other {n} present', { n: open.length })}</Btn>}
      <div className="list">{l.map((e) => <div className="item wrap" key={e.id}><span className="grow"><b><U>{e.d.name}</U></b>{e.d.work && <span className="muted small" style={{ display: 'block' }}><U>{e.d.work}</U></span>}</span><div className="row tight nowrap" role="group" aria-label={e.d.name}>{MARKS.map((k) => <Btn key={k} className={`mark ${k}`} pressed={of(e) === k} onClick={() => mark(app, [{ id: e.id, date: day, mark: of(e) === k ? null : k }])}>{t(MARK[k])}</Btn>)}</div></div>)}</div><p className="muted small">{t('Press the same button again to take a mark away.')}</p></>}</div>;
}

/* ---------- one employee ---------- */
export function EmployeePage() {
  const app = useApp(), { repo, t, run, toast } = app; const e = repo.live('employee', useRoute().parts[1]); const [edit, setEdit] = useState(false), [pay, setPay] = useState(false), [term, setTerm] = useState<number | 'new' | null>(null), [rv, setRv] = useState<string | null>(null); if (!e) return <Empty text={t('This record is no longer here.')} />;
  const d = e.d, cur = d.currency, today = localDate(), s = summaryOf(repo, e, today), pays = wagePaysOf(repo, e.id), left = hasLeft(d, today);
  return <div className="stack"><div className="card stack"><div className="row between"><h2><U>{d.name}</U></h2><div className="row">{left && <Badge>{t('Left')}</Badge>}<Btn onClick={() => setEdit(true)}>{t('Edit')}</Btn></div></div>{d.work && <div><U>{d.work}</U></div>}{d.phone && <div className="row"><Phone n={d.phone} /><a className="btn" href={`tel:${d.phone.replace(/[^\d+]/g, '')}`}>{t('Call')}</a></div>}
      <div className="grid2"><div><span className="muted small">{t('First day of work')}</span><br /><DateText d={d.from} /></div><div><span className="muted small">{t('Last day of work')}</span><br />{d.to ? <DateText d={d.to} /> : t('Still working here')}</div></div>{d.note && <p className="pre u" dir="auto">{d.note}</p>}</div>
    <div className="grid3"><div className="card stat"><b className="num"><bdi>{halvesText(s.present * 2 + s.half)}</bdi></b><span>{t('Days worked')}</span></div><div className="card stat"><b className="num"><bdi>{halvesText(s.absent * 2 + s.half)}</bdi></b><span>{t('Days absent')}</span></div><div className="card stat"><b className="num"><bdi>{s.open}</bdi></b><span>{t('Days without a mark')}</span></div></div>
    <div className="grid3"><Fig l="Earned until today" v={s.earned} cur={cur} /><Fig l="Paid" v={s.paid} cur={cur} /><Fig l={s.balance < 0 ? 'Paid in advance' : 'Still to pay'} v={Math.abs(s.balance)} cur={cur} k={s.balance < 0 ? 'note warn' : ''} /></div>
    {s.outside > 0 && <div className="note warn">{t('{n} marked days are outside the first and last day of work. They are not counted.', { n: s.outside })}</div>}
    <Calendar e={e} />
    <Section title={t('Payments')} actions={<Btn kind="pri" icon="add" onClick={() => setPay(true)}>{t('Record a payment')}</Btn>}>{pays.length ? <div className="list">{pays.map((p) => <div className="item wrap" key={p.id}><span className="grow"><b><Money v={p.d.amount} cur={p.d.currency} /></b> {p.d.reversalOf && <Badge k="warn">{t('Reversal')}</Badge>}{p.d.reversedBy && <Badge k="bad">{t('Reversed')}</Badge>}<span className="small" style={{ display: 'block' }}>{monthText(t, monthOf(p.d.date))}{(p.d.method || p.d.note) && <> · <U>{[p.d.method, p.d.note].filter(Boolean).join(' · ')}</U></>}</span></span><DateText d={p.d.date} />{!p.d.reversedBy && !p.d.reversalOf && <Btn onClick={() => setRv(p.id)}>{t('Reverse')}</Btn>}</div>)}</div> : <Empty text={t('Nothing paid yet. A wrong entry is corrected with Reverse, never by editing.')} />}</Section>
    <Section title={t('Month by month')}>{s.months.map((m) => <div className="card stack" key={m.month}><div className="row between"><h3>{monthText(t, m.month)}</h3><span className="small">{t('Worked {a} days, absent {b}', { a: halvesText(m.present * 2 + m.half), b: halvesText(m.absent * 2 + m.half) })}</span></div>
      {m.parts.map((p, i) => <div className="small" key={i}><span className="muted">{p.term.basis === 'daily' ? t('{n} days at the daily pay', { n: halvesText(p.halves) }) : t('{n} paid days of {m} in the month', { n: halvesText(p.halves), m: p.length })}</span><br /><Ltr><span className="num">{p.term.basis === 'daily' ? `${fmtMoney(p.term.rate, cur)} × ${halvesText(p.halves)}` : `${fmtMoney(p.term.rate, cur)} × ${halvesText(p.halves)} ÷ ${p.length}`} = {fmtMoney(p.amount, cur)}</span></Ltr></div>)}
      <div className="row between"><span>{t('Earned')}: <b><Money v={m.earned} cur={cur} /></b></span><span>{t('Paid in this month')}: <b><Money v={m.paid} cur={cur} /></b></span></div></div>)}
      {!s.months.length && <p className="muted">{t('The first day of work has not come yet.')}</p>}</Section>
    <Section title={t('Agreed pay')} actions={<Btn onClick={() => setTerm('new')}>{t('Change the pay')}</Btn>}><div className="list">{d.pay.map((p, i) => <div className="item wrap" key={i}><span className="grow"><b><Money v={p.rate} cur={cur} /></b> {p.basis === 'daily' ? t('a day') : t('a month')}<span className="muted small" style={{ display: 'block' }}>{t('From {d}', { d: i ? p.from : d.from })}{p.basis === 'monthly' && <> · {p.cut ? t('Absent days are taken off') : t('Absent days do not change it')}</>}</span></span><Btn onClick={() => setTerm(i)}>{t('Edit')}</Btn>{i > 0 && <Btn icon="close" kind="plain" label={t('Remove')} onClick={() => run(async () => { const x = repo.tx(); removePay(x, e.id, i); const u = await x.commit(); toast(t('Removed'), u); })} />}</div>)}</div>
      <p className="muted small">{termOn(d.pay, today).basis === 'daily' ? t('Daily pay counts present days, and half for a half day. A day without a mark is not paid.') : t('A monthly salary is divided by the days of that month and counted day by day until today. A day without a mark is paid, so a weekly holiday needs no mark.')}</p></Section>
    <Btn kind="bad" onClick={() => run(async () => { const x = repo.tx(); x.trash(e.id); const u = await x.commit(); toast(t('{n} moved to Trash', { n: 1 }), u); go('employees'); })}>{t('Move to Trash')}</Btn>
    {edit && <EmployeeForm e={e} onClose={() => setEdit(false)} />}{pay && <WageForm e={e} balance={s.balance} onClose={() => setPay(false)} />}{term !== null && <PayForm e={e} at={term === 'new' ? null : term} onClose={() => setTerm(null)} />}
    {rv && <Form title={t('Reverse')} draft={`rw${rv}`} init={{ note: '' }} fields={[{ k: 'note', label: 'Reason', req: true }]} onClose={() => setRv(null)} save={async (v) => { const x = repo.tx(); reverse(repo, x, 'wagePay', rv, String(v.note)); await x.commit(); }} />}</div>;
}
const SHORT = { present: 'P', half: 'H', absent: 'A' } as const;
function Calendar({ e }: { e: Row<'employee'> }) {
  const { repo, t } = useApp(); const today = localDate(), last = e.d.to && e.d.to < today ? e.d.to : today; const [m, setM] = useState(monthOf(last < e.d.from ? e.d.from : last)), [day, setDay] = useState<string | null>(null); const marks = marksOf(repo, e.id); const lead = new Date(`${m}-01T00:00:00Z`).getUTCDay();
  return <Section title={t('Attendance')}><div className="card stack"><div className="row between nowrap"><Btn className="backbtn" icon="back" label={t('Month before')} disabled={m <= monthOf(e.d.from)} onClick={() => setM(shiftMonth(m, -1))} /><b>{monthText(t, m)}</b><Btn className="nextbtn" icon="back" label={t('Month after')} disabled={m >= monthOf(last)} onClick={() => setM(shiftMonth(m, 1))} /></div>
    <div className="cal"><>{(['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const).map((w) => <span key={w} className="small muted">{t(w)}</span>)}{Array.from({ length: lead }, (_, i) => <span key={`x${i}`} />)}</>{Array.from({ length: daysIn(m) }, (_, i) => { const d = `${m}-${String(i + 1).padStart(2, '0')}`, k = marks.get(d)?.d.mark; return <button type="button" key={d} className={`day ${k ? KIND_OF[k] : ''}`} disabled={d > today || !employedOn(e.d, d)} aria-label={`${d}: ${k ? t(MARK[k]) : t('No mark')}`} onClick={() => setDay(d)}><b>{i + 1}</b><span>{k ? t(SHORT[k]) : ' '}</span></button>; })}</div>
    <p className="muted small">{t('Press a day to mark it. P is present, H is half a day, A is absent.')}</p></div>{day && <DayForm key={day} e={e} date={day} onClose={() => setDay(null)} />}</Section>;
}
export type { Employee };
