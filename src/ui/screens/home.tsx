import { useState } from 'react';
import { go, type Row, useApp, useRoute } from '../ctx';
import { Badge, Btn, DateText, Empty, type FF, Form, Input, Item, Section, U, type Vals } from '../kit';
import { projectName, isOverdue, type Repo } from '../../domain/repo';
import { addDays, daysBetween, localDate, normalize } from '../../core/text';
import { duplicateStructure, fulfilment, linkMap } from '../../domain/ops';
import { TRADES } from '../../domain/presets';
import { options, PSTATUS, STAGE } from '../labels';
import { CURRENCIES } from '../../core/money';
import type { Project } from '../../core/schema';
import { LicenceNote } from './licence';
import { partyPick } from './people';
import { StaffItem } from './staff';
import { DriveNote } from './drive';
import { sync } from '../../sync/live';

export function pendingMeasures(app: ReturnType<typeof useApp>) { const { repo } = app; return repo.list('measurement').filter((m) => repo.live('project', m.d.projectId) && repo.get('measurementRev', m.d.currentRevId)?.d.status !== 'final'); }
export function dueDeliveries(app: ReturnType<typeof useApp>) { const { repo } = app; return repo.list('order').filter((o) => ['ready', 'partiallyDelivered'].includes(o.d.stage) && fulfilment(repo, o).some((f) => f.outstanding > 0)); }
export function openWork(app: ReturnType<typeof useApp>, pid?: string) {
  const { repo, t } = app, today = localDate(); const out: { id: string; title: string; due?: string; to: string; kind: string }[] = [];
  for (const o of repo.list('order', pid)) if (o.d.due && !['installed', 'completed', 'cancelled'].includes(o.d.stage)) out.push({ id: o.id, title: `${o.d.number} ${o.d.title}`, due: o.d.due, to: `order/${o.id}`, kind: t('Order') });
  for (const k of repo.list('task', pid)) if (!k.d.done) out.push({ id: k.id, title: k.d.title, due: k.d.due, to: k.d.projectId ? `project/${k.d.projectId}/diary` : 'home', kind: t('Reminder') });
  for (const v of repo.list('visit', pid)) if (v.d.next && !repo.list('visit', v.d.projectId).some((x) => x.d.date >= v.d.next!)) out.push({ id: v.id, title: t('Site visit'), due: v.d.next, to: `project/${v.d.projectId}/diary`, kind: v.d.next < today ? t('Missed visit') : t('Next visit') });
  return out.sort((a, b) => ((a.due ?? '9') < (b.due ?? '9') ? -1 : 1));
}
export function backupAge(app: ReturnType<typeof useApp>) { const { repo, t } = app, m = repo.marks, s = repo.settings; const has = repo.rows.size > 2 && m.changes > 1; const since = m.lastExport ? m.changes - m.lastExport.changes : m.changes; const days = m.lastExport ? daysBetween(m.lastExport.at.slice(0, 10), localDate()) : null; const due = has && (m.lastExport ? days! >= s.remindDays || since >= s.remindChanges : since >= 5); return { due, text: m.lastExport ? (days === 0 ? t('Exported today') : t('Exported {n} days ago', { n: days! })) : t('No backup yet'), since }; }
export function Home() {
  const app = useApp(), { repo, t, add } = app; const links = linkMap(repo); const inbox = repo.list('clip').filter((c) => !links.has(c.id) && !c.d.archived); const ps = repo.list('project').filter((p) => !p.d.archived).sort((a, b) => lastTouch(app, b) - lastTouch(app, a)); const last = ps[0]; const pm = pendingMeasures(app), dd = dueDeliveries(app), b = backupAge(app), work = openWork(app).filter((w) => w.due && w.due <= addDays(localDate(), 7)); const flags = repo.list('flag').filter((f) => !f.d.resolved);
  return <div className="stack"><LicenceNote /><DriveNote />
    {b.due && sync.get().phase !== 'off' && <div className="note warn row between"><span>{t('It is time to save a backup file as well.')} {b.text}.</span><Btn onClick={() => go('data')}>{t('Back up now')}</Btn></div>}
    <div className="grid3">
      <Stat n={inbox.length} label={t('In the Inbox')} to="inbox" /><Stat n={pm.length} label={t('Pending measurements')} to="pending/measurements" /><Stat n={dd.length} label={t('Deliveries due')} to="pending/deliveries" />{flags.length > 0 && <Stat n={flags.length} label={t('To review')} to="pending/review" warn />}
    </div>
    <StaffItem />
    {!ps.length && !inbox.length && <Empty text={t('Nothing saved yet. Save a note or a photo now and sort it later, or start with a project.')}><Btn kind="pri" icon="add" onClick={() => add.open()}>{t('Add a note or photo')}</Btn><Btn onClick={() => go('projects?new=1')}>{t('New project')}</Btn></Empty>}
    {last && <Section title={t('Last project')}><div className="list"><ProjectItem p={last} /></div></Section>}
    {work.length > 0 && <Section title={t('Due this week')}><div className="list">{work.slice(0, 6).map((w) => <Item key={w.id} to={w.to} title={<U>{w.title}</U>} sub={w.kind} end={<Due d={w.due} />} />)}</div></Section>}
    {ps.length > 1 && <Section title={t('Active projects')} actions={<Btn onClick={() => go('projects')}>{t('All projects')}</Btn>}><div className="list">{ps.slice(1, 6).map((p) => <ProjectItem key={p.id} p={p} />)}</div></Section>}
    <Item to="data" title={t('Backup')} sub={`${b.text}${b.since > 0 && repo.marks.lastExport ? ` · ${t('{n} changes since', { n: b.since })}` : ''}`} />
  </div>;
}
export const Due = ({ d }: { d?: string }) => { const { t } = useApp(); return d ? <Badge k={isOverdue(d, localDate()) ? 'bad' : ''}>{isOverdue(d, localDate()) ? `${t('Overdue')} ` : ''}<DateText d={d} /></Badge> : null; };
const Stat = ({ n, label, to, warn }: { n: number; label: string; to: string; warn?: boolean }) => <button type="button" className={`card stat ${warn ? 'note warn' : ''}`} style={{ cursor: 'pointer' }} onClick={() => go(to)}><b>{n}</b><span>{label}</span></button>;
function lastTouch({ repo }: ReturnType<typeof useApp>, p: Row<'project'>) { let m = Date.parse(p.updatedAt); for (const l of repo.list('link', p.id)) m = Math.max(m, Date.parse(l.updatedAt)); for (const l of repo.list('measurementRev', p.id)) m = Math.max(m, Date.parse(l.updatedAt)); for (const l of repo.list('order', p.id)) m = Math.max(m, Date.parse(l.updatedAt)); return m; }
export function ProjectItem({ p }: { p: Row<'project'> }) { const { repo, t } = useApp(); const c = repo.get('party', p.d.clientId); return <Item to={`project/${p.id}`} title={<U>{projectName(p)}</U>} sub={<><U>{c?.d.name}</U>{c && p.d.site ? ' · ' : ''}<U>{p.d.site}</U></>} end={<><Badge k={p.d.status === 'active' ? 'pri' : ''}>{t(PSTATUS[p.d.status])}</Badge><Due d={p.d.status === 'completed' ? undefined : p.d.dueDate} /></>} />; }

export function Pending() { const app = useApp(), { repo, t } = app; const k = useRoute().parts[1]; const name = (id: string) => { const p = repo.get('project', id); return p ? projectName(p) : ''; };
  if (k === 'measurements') { const l = pendingMeasures(app); return <Section title={t('Pending measurements')}>{l.length ? <div className="list">{l.map((m) => <Item key={m.id} to={`measurement/${m.id}`} title={<U>{`${m.d.item} ${m.d.label}`}</U>} sub={<U>{name(m.d.projectId)}</U>} />)}</div> : <Empty text={t('No measurement is waiting.')} />}</Section>; }
  if (k === 'deliveries') { const l = dueDeliveries(app); return <Section title={t('Deliveries due')}>{l.length ? <div className="list">{l.map((o) => <Item key={o.id} to={`order/${o.id}`} title={<U>{`${o.d.number} ${o.d.title}`}</U>} sub={<><U>{name(o.d.projectId)}</U> · {t(STAGE[o.d.stage])}</>} end={<Due d={o.d.due} />} />)}</div> : <Empty text={t('Nothing is waiting for delivery.')} />}</Section>; }
  const l = repo.list('flag').filter((f) => !f.d.resolved); return <Section title={t('To review')}>{l.length ? <div className="list">{l.map((f) => { const r = repo.rows.get(f.d.targetId); return <Item key={f.id} to={r ? routeFor(r) : 'home'} title={<U>{r ? titleOf(r, t, repo) : ''}</U>} sub={<><U>{f.d.note}</U> · <U>{name(f.d.projectId)}</U></>} end={<Badge k="warn">{t('Needs review')}</Badge>} />; })}</div> : <Empty text={t('Nothing needs review.')} />}</Section>; }
export function titleOf(r: Row, t: (k: string) => string, repo?: Repo): string { if (repo && r.type === 'measurementRev') { const x = r as Row<'measurementRev'>, m = repo.get('measurement', x.d.measurementId); if (m) return `${m.d.item} ${m.d.label} · ${x.d.no}`; } if (repo && r.type === 'drawingRev') { const x = r as Row<'drawingRev'>, m = repo.get('drawing', x.d.drawingId); if (m) return `${m.d.sheet} ${x.d.label}`; } if (repo && (r.type === 'attendance' || r.type === 'wagePay')) { const x = r.d as { employeeId: string; date: string }; return `${repo.get('employee', x.employeeId)?.d.name ?? ''} ${x.date}`.trim(); } const d = r.d as unknown as Record<string, unknown>; const s = ['title', 'name', 'item', 'sheet', 'viewpoint', 'note', 'number'].map((k) => d[k]).find((x) => typeof x === 'string' && x); return r.type === 'project' ? projectName(r as Row<'project'>) : `${(s as string) ?? ''}` || t(({ delivery: 'Delivery', visit: 'Site visit', txn: 'Payment or cost', attendance: 'Attendance', wagePay: 'Wage payment', measurementRev: 'Measurement revision', drawingRev: 'Drawing revision' } as Record<string, string>)[r.type] ?? 'Record'); }
export function routeFor(r: Row): string { const p = (r.d as { projectId?: string }).projectId; switch (r.type) { case 'clip': case 'order': case 'design': case 'material': case 'party': case 'drawing': case 'measurement': case 'estimate': case 'boq': case 'quote': case 'cutlist': case 'employee': return `${r.type}/${r.id}`; case 'project': return `project/${r.id}`; case 'annotation': return `annotate/${(r.d as { clipId: string }).clipId}/${r.id}`; case 'measurementRev': return `measurement/${(r.d as { measurementId: string }).measurementId}`; case 'layout': return `cutlist/${(r.d as { cutlistId: string }).cutlistId}`; default: return p ? `project/${p}` : 'home'; } }

export const projectFields = (app: ReturnType<typeof useApp>, isNew: boolean): FF[] => [
  { k: 'title', label: 'Project title', req: true }, ...(isNew ? [] : [{ k: 'number', label: 'Project number', req: true } as FF]), { k: 'trade', label: 'Kind of work', type: 'select', options: TRADES, half: true }, { k: 'status', label: 'Status', type: 'select', options: options(PSTATUS), half: true }, partyPick(app.repo, 'client', { k: 'clientId', none: 'No client yet' }),
  { k: 'site', label: 'Site address', hint: 'Plain text. Your location is never needed.' }, { k: 'startDate', label: 'Start date', type: 'date', half: true }, { k: 'dueDate', label: 'Due date', type: 'date', half: true }, ...(isNew || !app.repo.list('txn').length ? [{ k: 'currency', label: 'Currency', type: 'select', options: CURRENCIES.map((c) => ({ key: c, label: c, raw: true })) } as FF] : []),
];
export function ProjectForm({ p, onClose }: { p?: Row<'project'>; onClose: () => void }) { const app = useApp(), { repo, t } = app; const s = repo.settings; return <Form title={p ? t('Edit project') : t('New project')} draft={`project${p?.id ?? 'new'}`} base={p} latest={() => (p ? repo.get('project', p.id) : undefined)} fields={projectFields(app, !p)} init={p ? (p.d as unknown as Vals) : { title: '', trade: s.trade, status: 'active', site: '', currency: s.currency }} onClose={onClose}
  save={async (v, base) => { const tx = repo.tx(); if (p) tx.update('project', p.id, v as unknown as Partial<Project>, base); else { const n = tx.create('project', { ...(v as unknown as Project), number: repo.nextNumber('P') }); await tx.commit(); setTimeout(() => go(`project/${n.id}`)); return; } await tx.commit(); }} />; }
export function Projects() {
  const app = useApp(), { repo, t, run } = app; const r = useRoute(); const [q, setQ] = useState(''), [st, setSt] = useState(''), [arch, setArch] = useState(false); const [make, setMake] = useState(r.query.get('new') === '1'); const n = normalize(q);
  const l = repo.list('project').filter((p) => !!p.d.archived === arch && (!st || p.d.status === st) && (!n || repo.matches(p, n) || normalize(repo.get('party', p.d.clientId)?.d.name ?? '').includes(n))).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  return <div className="stack"><div className="row between"><h2>{t('Projects')}</h2><Btn kind="pri" icon="add" onClick={() => setMake(true)}>{t('New project')}</Btn></div>
    <div className="grid2"><Input f={{ k: 'q', label: 'Search number, client or place' }} v={q} on={(x) => setQ(String(x))} /><Input f={{ k: 's', label: 'Status', type: 'select', none: 'All', options: options(PSTATUS) }} v={st} on={(x) => setSt(String(x ?? ''))} /></div>
    <label className="check"><input type="checkbox" checked={arch} onChange={(e) => setArch(e.target.checked)} /><span>{t('Show archived projects')}</span></label>
    {l.length ? <div className="list">{l.map((p) => <div key={p.id}><ProjectItem p={p} />{arch && <div className="row" style={{ padding: '0 14px 10px' }}><Btn onClick={() => run(async () => { const x = repo.tx(); x.update('project', p.id, { archived: false }); await x.commit(); }, t('Reopened'))}>{t('Reopen')}</Btn></div>}</div>)}</div> : <Empty text={q || st ? t('No project matches.') : arch ? t('No archived projects.') : t('No projects yet. A title is enough to start.')}>{!q && !arch && <Btn kind="pri" onClick={() => setMake(true)}>{t('New project')}</Btn>}</Empty>}
    {make && <ProjectForm onClose={() => { setMake(false); if (r.query.get('new')) go('projects', true); }} />}</div>;
}
export function DuplicateProject({ p, onClose }: { p: Row<'project'>; onClose: () => void }) { const { repo, t } = useApp(); return <Form title={t('Duplicate the structure')} draft={`dup${p.id}`} init={{ title: '' }} fields={[{ k: 'title', label: 'Title of the new project', req: true, hint: 'Only rooms and zones are copied. Client, address, notes, photos and prices are not.' }]} onClose={onClose} save={async (v) => { const x = repo.tx(); const n = duplicateStructure(repo, x, p.id, String(v.title)); await x.commit(); setTimeout(() => go(`project/${n.id}`)); }} />; }
