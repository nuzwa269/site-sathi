import { type ReactNode, useState } from 'react';
import { go, type Row, useApp, useRoute } from '../ctx';
import { Badge, Btn, DateText, Empty, FlagNote, Form, Item, Money, opt, Section, Tabs, To, U, type Vals } from '../kit';
import { projectName, isOverdue } from '../../domain/repo';
import { localDate } from '../../core/text';
import { ClipBrowser, FlagBadge } from './clips';
import { DuplicateProject, Due, openWork, ProjectForm } from './home';
import { DesignGrid } from './designs';
import { DrawingsTab } from './drawings';
import { MeasureTab } from './measure';
import { OrdersTab } from './orders';
import { addTxnSummary, MoneyTab } from './money';
import { EstimatesTab } from './estimates';
import { WorkshopTab } from './workshop';
import { DiaryTab } from './diary';
import { PresentTab } from './present';
import { ReportsTab } from './reports';
import { PSTATUS, ZKIND, options } from '../labels';
import { TRADES } from '../../domain/presets';
import type { Module, Zone } from '../../core/schema';
import { subtree } from '../../domain/ops';

const TABS: { key: string; label: string; mod?: Module }[] = [
  { key: 'overview', label: 'Overview' }, { key: 'rooms', label: 'Rooms' }, { key: 'clips', label: 'Clips' }, { key: 'designs', label: 'Designs', mod: 'designs' }, { key: 'drawings', label: 'Drawings', mod: 'drawings' }, { key: 'measurements', label: 'Measurements' }, { key: 'materials', label: 'Materials', mod: 'materials' }, { key: 'orders', label: 'Orders', mod: 'orders' }, { key: 'files', label: 'Files' },
  { key: 'estimates', label: 'Estimates and quotes', mod: 'estimating' }, { key: 'money', label: 'Money', mod: 'money' }, { key: 'workshop', label: 'Workshop', mod: 'workshop' }, { key: 'diary', label: 'Site diary', mod: 'diary' }, { key: 'present', label: 'Client view', mod: 'presentation' }, { key: 'reports', label: 'Reports' },
];
export function ProjectPage() {
  const app = useApp(), { repo, t, run, toast, ask } = app; const r = useRoute(); const id = r.parts[1]!, tab = r.parts[2] ?? 'overview', room = r.query.get('room') ?? undefined; const p = repo.live('project', id); const [edit, setEdit] = useState(false), [dup, setDup] = useState(false);
  if (!p) return <Empty text={t('This record is no longer here.')} />; const c = repo.get('party', p.d.clientId); const tabs = TABS.filter((x) => !x.mod || repo.settings.modules[x.mod]); const today = localDate(); const late = p.d.status !== 'completed' && isOverdue(p.d.dueDate, today); const lateWork = openWork(app, id).filter((w) => isOverdue(w.due, today));
  const nav = (k: string) => go(`project/${id}/${k}${room ? `?room=${room}` : ''}`);
  const archive = () => run(async () => { const x = repo.tx(); x.update('project', id, { archived: !p.d.archived }); const u = await x.commit(); toast(p.d.archived ? t('Reopened') : t('Archived'), u); });
  const trash = async () => { if (!(await ask({ title: t('Move this project to Trash?'), body: t('Its records stay with it and come back when you restore it. Shared contacts and clips are not touched.'), yes: t('Move to Trash'), bad: true }))) return; await run(async () => { const x = repo.tx(); x.trash(id); const u = await x.commit(); toast(t('{n} moved to Trash', { n: 1 }), u); go('projects'); }); };
  const body: Record<string, () => ReactNode> = {
    overview: () => <Overview p={p} />, rooms: () => <Rooms p={p} />, clips: () => <ClipBrowser scope={{ projectId: id }} zone={room} />, designs: () => <DesignGrid projectId={id} />, drawings: () => <DrawingsTab projectId={id} />, measurements: () => <MeasureTab projectId={id} zone={room} />, materials: () => <ProjectMaterials id={id} />, orders: () => <OrdersTab projectId={id} zone={room} />,
    files: () => <ClipBrowser key="files" scope={{ projectId: id }} zone={room} only={isDoc} />, estimates: () => <EstimatesTab projectId={id} />, money: () => <MoneyTab projectId={id} />, workshop: () => <WorkshopTab projectId={id} />, diary: () => <DiaryTab projectId={id} />, present: () => <PresentTab projectId={id} />, reports: () => <ReportsTab projectId={id} />,
  };
  return <div className="stack"><div className="card stack"><div className="row between"><h2><U>{projectName(p)}</U></h2><div className="row tight"><Badge k={p.d.status === 'active' ? 'pri' : ''}>{t(PSTATUS[p.d.status])}</Badge>{p.d.archived && <Badge>{t('Archived')}</Badge>}{late && <Badge k="bad">{t('Overdue')}</Badge>}</div></div>
    <p className="small">{c && <button type="button" className="btn plain" onClick={() => go(`party/${c.id}`)}><U>{c.d.name}</U></button>}<U>{p.d.site}</U>{p.d.site && ' · '}{t(TRADES.find((x) => x.key === p.d.trade)!.label)}{p.d.startDate && <> · <DateText d={p.d.startDate} /></>}{p.d.dueDate && <><To /><DateText d={p.d.dueDate} /></>}</p>{lateWork.length > 0 && <p><Badge k="bad">{t('{n} open items overdue', { n: lateWork.length })}</Badge></p>}
    <div className="row"><Btn onClick={() => setEdit(true)}>{t('Edit')}</Btn><Btn onClick={() => setDup(true)}>{t('Duplicate the structure')}</Btn><Btn onClick={archive}>{p.d.archived ? t('Reopen') : t('Archive')}</Btn><Btn kind="bad" onClick={trash}>{t('Move to Trash')}</Btn></div></div>
    <Tabs tabs={tabs} value={tab} on={nav} label={t('Project sections')} />{room && repo.live('zone', room) && <div className="row"><Badge k="pri"><U>{repo.get('zone', room)!.d.name}</U></Badge><Btn onClick={() => go(`project/${id}/${tab}`)}>{t('Show the whole project')}</Btn></div>}
    <div role="tabpanel">{(body[tab] ?? body.overview)!()}</div>{edit && <ProjectForm p={p} onClose={() => setEdit(false)} />}{dup && <DuplicateProject p={p} onClose={() => setDup(false)} />}</div>;
}
const isDoc = (c: Row<'clip'>) => c.d.kind === 'document';
function Overview({ p }: { p: Row<'project'> }) {
  const app = useApp(), { repo, t } = app; const [note, setNote] = useState(false); const pn = repo.list('privateNote').find((n) => n.d.targetId === p.id); const work = openWork(app, p.id).slice(0, 6); const flags = repo.list('flag', p.id).filter((f) => !f.d.resolved); const cur = repo.list('drawing', p.id).filter((d) => d.d.currentRevId); const sel = repo.list('design', p.id).filter((d) => d.d.selection === 'selected'); const sum = repo.settings.modules.money ? addTxnSummary(repo, p.id) : null;
  return <div className="stack">{flags.length > 0 && <button type="button" className="note warn" style={{ textAlign: 'start', cursor: 'pointer' }} onClick={() => go('pending/review')}><b>{t('{n} items need review', { n: flags.length })}</b></button>}
    <div className="grid2"><Section title={t('Due next')}>{work.length ? <div className="list">{work.map((w) => <Item key={w.id} to={w.to} title={<U>{w.title}</U>} sub={w.kind} end={<Due d={w.due} />} />)}</div> : <Empty text={t('No dated work.')} />}</Section>
      <Section title={t('Current drawings')}>{cur.length ? <div className="list">{cur.map((d) => <Item key={d.id} to={`drawing/${d.id}`} title={<U>{`${d.d.sheet} ${d.d.title}`}</U>} end={<Badge k="good"><U>{repo.get('drawingRev', d.d.currentRevId)?.d.label}</U></Badge>} />)}</div> : <Empty text={t('No drawing is issued.')} />}</Section>
      {sel.length > 0 && <Section title={t('Selected designs')}><div className="list">{sel.map((d) => <Item key={d.id} to={`design/${d.id}`} title={<U>{d.d.name}</U>} sub={<U>{d.d.finish}</U>} />)}</div></Section>}
      {sum && <Section title={t('Money')} actions={<Btn onClick={() => go(`project/${p.id}/money`)}>{t('Open')}</Btn>}><div className="card grid2"><div>{t('Contract')}<br /><b><Money v={sum.contract} cur={sum.currency} /></b></div><div>{sum.balance < 0 ? t('Credit to client') : t('Client still owes')}<br /><b><Money v={Math.abs(sum.balance)} cur={sum.currency} /></b></div></div></Section>}</div>
    <Section title={t('Private notes')} actions={<Btn onClick={() => setNote(true)}>{pn ? t('Edit') : t('Add')}</Btn>}><div className={`card pre u ${repo.settings.blurPrivate ? 'blur' : ''}`} dir="auto" tabIndex={0}>{pn?.d.text || <span className="muted">{t('Only for you. Never part of quotations or client files.')}</span>}</div></Section>
    {note && <PrivateNoteForm target={p.id} projectId={p.id} onClose={() => setNote(false)} />}</div>;
}
export function PrivateNoteForm({ target, projectId, onClose }: { target: string; projectId?: string; onClose: () => void }) { const { repo, t } = useApp(); const n = repo.list('privateNote').find((x) => x.d.targetId === target); return <Form title={t('Private notes')} draft={`pn${target}`} base={n} init={{ text: n?.d.text ?? '' }} fields={[{ k: 'text', label: 'Text', type: 'area' }]} onClose={onClose} save={async (v, base) => { const x = repo.tx(); if (n) x.update('privateNote', n.id, { text: String(v.text) }, base); else x.create('privateNote', { targetId: target, ...(projectId ? { projectId } : {}), text: String(v.text) }); await x.commit(); }} />; }
function Rooms({ p }: { p: Row<'project'> }) {
  const { repo, t, run, toast, add } = useApp(); const zones = repo.list('zone', p.id); const [edit, setEdit] = useState<Row<'zone'> | { parent?: string } | null>(null); const row = edit && 'id' in edit ? edit : undefined;
  const links = repo.list('link', p.id), ms = repo.list('measurement', p.id); const Node = ({ z, d }: { z: Row<'zone'>; d: number }) => { const n = links.filter((l) => l.d.zoneId === z.id && repo.live('clip', l.d.clipId)).length, m = ms.filter((x) => x.d.zoneId === z.id).length; return <><div className="item wrap" style={{ paddingInlineStart: 14 + d * 18 }}><button type="button" className="btn plain grow" style={{ justifyContent: 'start' }} onClick={() => go(`project/${p.id}/clips?room=${z.id}`)}><b><U>{z.d.name}</U></b> <span className="muted small">{t(ZKIND[z.d.kind])} · {t('{n} clips, {m} measurements', { n, m })}</span></button><Btn icon="add" label={t('Add to {x}', { x: z.d.name })} onClick={() => add.open({ projectId: p.id, zoneId: z.id })} /><Btn onClick={() => setEdit({ parent: z.id })}>{t('Add inside')}</Btn><Btn onClick={() => setEdit(z)}>{t('Edit')}</Btn></div>{zones.filter((x) => x.d.parentId === z.id).map((x) => <Node key={x.id} z={x} d={d + 1} />)}</>; };
  const top = zones.filter((z) => !z.d.parentId || !repo.live('zone', z.d.parentId)); const parents = row ? zones.filter((z) => !subtree(repo, row.id).has(z.id)) : zones;
  return <Section title={t('Rooms and zones')} actions={<Btn kind="pri" icon="add" onClick={() => setEdit({})}>{t('Add')}</Btn>}>{top.length ? <div className="list">{top.map((z) => <Node key={z.id} z={z} d={0} />)}</div> : <Empty text={t('Add floors, rooms or furniture pieces, for example Ground floor and then Kitchen inside it.')} />}
    {edit && <Form key={row?.id ?? 'n'} title={row ? t('Edit') : t('Add room or zone')} draft={`zone${row?.id ?? 'new'}${p.id}`} base={row} init={row ? (row.d as unknown as Vals) : { name: '', kind: 'room', parentId: (edit as { parent?: string }).parent }} fields={[{ k: 'name', label: 'Name', req: true }, { k: 'kind', label: 'Kind', type: 'select', options: options(ZKIND), half: true }, { k: 'parentId', label: 'Inside', type: 'select', none: 'Top level', options: opt(parents, (z) => z.d.name), half: true }]} onClose={() => setEdit(null)} save={async (v, base) => { const x = repo.tx(); if (row) x.update('zone', row.id, { ...(v as unknown as Zone), parentId: (v.parentId as string) || undefined }, base); else x.create('zone', { ...(v as unknown as Zone), projectId: p.id }); await x.commit(); }}
      extra={() => row && <Btn kind="bad" onClick={() => run(async () => { const x = repo.tx(); x.trash(row.id); const u = await x.commit(); toast(t('{n} moved to Trash', { n: 1 }), u); setEdit(null); })}>{t('Move to Trash')}</Btn>} />}</Section>;
}
function ProjectMaterials({ id }: { id: string }) {
  const { repo, t } = useApp(); const use = new Map<string, Set<string>>(); const put = (m: string | undefined, w: string) => { if (m) use.set(m, (use.get(m) ?? new Set()).add(w)); };
  for (const d of repo.list('design', id)) put(d.d.materialId, d.d.name); for (const o of repo.list('order', id)) for (const l of o.d.lines) put(l.materialId, `${o.d.number} ${l.piece}`); for (const e of repo.list('estimate', id)) put(e.d.materialId, e.d.title); for (const l of repo.list('link', id)) put(repo.live('clip', l.d.clipId)?.d.materialId, repo.get('clip', l.d.clipId)!.d.title);
  const l = [...use].map(([k, v]) => [repo.live('material', k), v] as const).filter((x) => x[0]); return <Section title={t('Materials used here')} actions={<Btn onClick={() => go('materials')}>{t('Material catalogue')}</Btn>}>{l.length ? <div className="list">{l.map(([m, v]) => <Item key={m!.id} to={`material/${m!.id}`} title={<U>{m!.d.name}</U>} sub={<U>{[...v].join(', ')}</U>} end={<Badge>{t(m!.d.category)}</Badge>} />)}</div> : <Empty text={t('Materials appear here when a design, order or estimate uses them.')} />}</Section>;
}
export { FlagNote, FlagBadge };
