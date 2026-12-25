import { type Clip, type ClipKind, type DrawingRev, type DrawingStatus, type Flag, type Link, type MeasureEntry, type MeasurementRev, type Order, type OrderStage, type Row, refsOf, type Settings, type Trade } from '../core/schema';
import type { Admitted } from '../media/admit';
import { canonical, quickHash } from '../core/hash';
import { localDate, normalize } from '../core/text';
import { parseQuantity } from '../core/units';
import { Repo, RuleError, Tx } from './repo';
import { FOLDERS, folderId, GROUPS_FOR, MODULES_FOR } from './presets';

/* ---------- setup ---------- */
export function applyTrade(repo: Repo, tx: Tx, trade: Trade, extra: Partial<Settings> = {}) {
  tx.settings({ trade, modules: { ...MODULES_FOR[trade] }, ...extra });
  for (const g of GROUPS_FOR[trade]) FOLDERS[g]!.forEach((name, i) => { const id = folderId(g, i); if (!repo.rows.has(id) && ![...repo.rows.values()].some((r) => r.type === 'tomb' && (r.d as { of: string }).of === id)) tx.create('folder', { key: `${g}.${i}`, name, group: g }, id); });
}
/* ---------- clips ---------- */
export interface Target { projectId?: string; zoneId?: string; folderId?: string; orderId?: string }
export function classify(text: string): ClipKind {
  const s = text.trim();
  if (/^https?:\/\/\S+$/i.test(s)) return 'link';
  if (/(?:^|\s)(?:rs\.?|pkr|usd|\$|€|£|روپے)\s*\d|\d[\d,.]*\s*(?:\/-|rs\b|pkr\b|rupees|روپے)/i.test(s)) return 'price';
  if (s.length < 60 && (parseQuantity(s, 'length').ok || parseQuantity(s, 'area').ok || /\d+\s*[x×*]\s*\d+/.test(s))) return 'measurement';
  if (/\b(please|must|use|install|make|change|do not|don't|should|need)\b|براہ|لگائیں|کریں|چاہیے|نہیں/i.test(s)) return 'instruction';
  return 'text';
}
export const titleFrom = (text: string) => (text.trim().split(/\r?\n/)[0] ?? '').slice(0, 80);
const baseClip = (): Omit<Clip, 'kind' | 'title' | 'text'> => ({ tags: [], source: 'typed', date: localDate(), uses: 0 });
/** Every candidate already in the same project (or the Inbox) with the same content. */
export function findDuplicate(repo: Repo, c: { text: string; asset?: string }, projectId?: string): Row<'clip'> | undefined {
  const n = normalize(c.text); if (!n && !c.asset) return undefined;
  return repo.list('clip').find((r) => (c.asset ? r.d.asset === c.asset : !r.d.asset && normalize(r.d.text) === n) && (projectId ? linksOf(repo, r.id).some((l) => l.d.projectId === projectId) : !linksOf(repo, r.id).length));
}
export function linksOf(repo: Repo, clipId: string): Row<'link'>[] { return repo.list('link').filter((l) => l.d.clipId === clipId); }
let linkIndex: { v: number; repo: Repo; m: Map<string, Row<'link'>[]> } | null = null;
export function linkMap(repo: Repo) { if (!linkIndex || linkIndex.v !== repo.version || linkIndex.repo !== repo) { const m = new Map<string, Row<'link'>[]>(); for (const l of repo.list('link')) { const a = m.get(l.d.clipId); if (a) a.push(l); else m.set(l.d.clipId, [l]); } linkIndex = { v: repo.version, repo, m }; } return linkIndex.m; }
export function place(tx: Tx, clipId: string, t: Target) { if (t.projectId) tx.create('link', { clipId, projectId: t.projectId, ...(t.zoneId ? { zoneId: t.zoneId } : {}), ...(t.folderId ? { folderId: t.folderId } : {}), ...(t.orderId ? { orderId: t.orderId } : {}) } as Link); }
export function addTextClip(tx: Tx, text: string, o: { kind?: ClipKind; title?: string; source?: string; html?: string; target?: Target; tags?: string[] } = {}): Row<'clip'> {
  if (!text.trim()) throw new RuleError('emptyNote');
  const c = tx.create('clip', { ...baseClip(), kind: o.kind ?? classify(text), title: o.title?.trim() || titleFrom(text), text, ...(o.html ? { html: o.html } : {}), source: o.source ?? 'typed', tags: o.tags ?? [] });
  place(tx, c.id, o.target ?? {}); return c;
}
export function addFileClip(tx: Tx, a: Admitted, o: { title?: string; text?: string; source?: string; thumb?: { digest: string; mime: string; bytes: Uint8Array } | null; target?: Target; tags?: string[] } = {}): Row<'clip'> {
  tx.asset(a); if (o.thumb) tx.asset(o.thumb);
  const c = tx.create('clip', { ...baseClip(), kind: a.image ? 'image' : 'document', title: o.title?.trim() || a.name.replace(/\.\w{1,5}$/, ''), text: o.text ?? '', asset: a.digest, ...(o.thumb ? { thumb: o.thumb.digest } : {}), mime: a.mime, ext: a.ext, size: a.size, ...(a.width ? { width: a.width, height: a.height } : {}), fileName: a.name, stillOnly: a.stillOnly || undefined, source: o.source ?? 'file', tags: o.tags ?? [] });
  place(tx, c.id, o.target ?? {}); return c;
}
export function assign(repo: Repo, tx: Tx, clipIds: string[], t: Target) {
  for (const id of clipIds) { const have = linksOf(repo, id).find((l) => l.d.projectId === t.projectId); if (have) tx.update('link', have.id, { zoneId: t.zoneId ?? have.d.zoneId, folderId: t.folderId ?? have.d.folderId, orderId: t.orderId ?? have.d.orderId }); else place(tx, id, t); }
}
/** Trash the clip and say which protected ones were left alone. */
export function trashClips(repo: Repo, tx: Tx, ids: string[]) { const kept: string[] = []; for (const id of ids) { if (repo.get('clip', id)?.d.protected) kept.push(id); else tx.trash(id); } return { moved: ids.length - kept.length, kept }; }
export function duplicateClip(tx: Tx, c: Row<'clip'>, links: Row<'link'>[], copyLabel: string) { const n = tx.create('clip', { ...c.d, title: `${c.d.title} (${copyLabel})`, uses: 0, protected: false, pinned: false }); for (const l of links) tx.create('link', { ...l.d, clipId: n.id }); return n; }
export function mergeText(clips: Row<'clip'>[], mode: 'newline' | 'bullets' | 'separator') { const t = clips.map((c) => c.d.text || c.d.title); return mode === 'newline' ? t.join('\n') : mode === 'bullets' ? t.map((x) => `• ${x}`).join('\n') : t.join('\n———\n'); }

/* ---------- review flags ---------- */
const DEPENDENT = new Set(['estimate', 'boq', 'cutlist', 'order', 'annotation', 'measurementRev', 'quote', 'layout']);
/** Flags every current record that was built on one of the given revisions. Runs inside the same commit as the change. */
export function flagDependents(repo: Repo, tx: Tx, projectId: string, oldIds: string[], sourceId: string, reason: Flag['reason'], note: string): number {
  const old = new Set(oldIds); let n = 0;
  const targets = new Map<string, true>();
  for (const r of repo.rows.values()) {
    if (!DEPENDENT.has(r.type) || r.deletedAt || (r.d as { projectId?: string }).projectId !== projectId) continue;
    if (r.type === 'estimate' && (r.d as { status: string }).status !== 'current') continue;
    if (r.type === 'measurementRev' && (r.d as MeasurementRev).status === 'superseded') continue;
    if ([...refsOf(r.d)].some((x) => old.has(x))) targets.set(r.id, true);
  }
  // A BOQ or layout built on a flagged estimate or cutting list is affected too.
  for (const r of repo.rows.values()) if ((r.type === 'boq' || r.type === 'layout') && !r.deletedAt && !targets.has(r.id) && [...refsOf(r.d)].some((x) => targets.has(x))) targets.set(r.id, true);
  for (const id of targets.keys()) { if (repo.list('flag', projectId).some((f) => f.d.targetId === id && f.d.sourceId === sourceId && !f.d.resolved)) continue; tx.create('flag', { projectId, targetId: id, sourceId, reason, note, at: new Date().toISOString() }); n++; }
  return n;
}
export const openFlags = (repo: Repo, targetId: string) => repo.list('flag').filter((f) => f.d.targetId === targetId && !f.d.resolved);
export function resolveFlag(tx: Tx, id: string, note: string) { tx.update('flag', id, { resolved: { at: new Date().toISOString(), note } }); }

/* ---------- drawings ---------- */
export function addDrawingRev(tx: Tx, o: { projectId: string; drawingId: string; label: string; date: string; issuer: string; source: string; remarks: string; status?: 'draft' | 'submitted'; file: Admitted; thumb?: { digest: string; mime: string; bytes: Uint8Array } | null }) {
  tx.asset(o.file); if (o.thumb) tx.asset(o.thumb); const status = o.status ?? 'draft';
  return tx.create('drawingRev', { projectId: o.projectId, drawingId: o.drawingId, label: o.label.trim(), date: o.date, issuer: o.issuer, source: o.source, remarks: o.remarks, status, asset: o.file.digest, mime: o.file.mime, ext: o.file.ext, fileName: o.file.name, ...(o.thumb ? { thumb: o.thumb.digest } : {}), log: [{ at: new Date().toISOString(), status, note: '' }] });
}
export const revsOf = (repo: Repo, drawingId: string) => repo.list('drawingRev').filter((r) => r.d.drawingId === drawingId).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
/** Only an explicit issue moves the current pointer. Withdrawing the current issue leaves none; nothing older is promoted. */
export function setDrawingStatus(repo: Repo, tx: Tx, revId: string, status: DrawingStatus, note = ''): number {
  const r = repo.get('drawingRev', revId); if (!r) throw new RuleError('missingRecord');
  if (r.d.status === status) return 0;
  if (status === 'superseded') throw new RuleError('supersedeByIssue');
  if (r.d.status === 'withdrawn' || r.d.status === 'superseded') throw new RuleError('reissueAsNew');
  if (r.d.status === 'issued' && status !== 'withdrawn') throw new RuleError('issuedLocked');
  const at = new Date().toISOString(), dw = repo.get('drawing', r.d.drawingId)!;
  const set = (x: Row<'drawingRev'>, s: DrawingStatus, n: string, more: Partial<DrawingRev> = {}) => tx.update('drawingRev', x.id, { status: s, log: [...x.d.log, { at, status: s, note: n }], ...more });
  let flags = 0;
  if (status === 'issued') {
    const prev = repo.get('drawingRev', dw.d.currentRevId);
    if (prev && prev.id !== revId) set(prev, 'superseded', `${dw.d.sheet} ${r.d.label}`);
    set(r, 'issued', note, { issuedAt: at, everIssued: true }); tx.update('drawing', dw.id, { currentRevId: revId });
    const olds = revsOf(repo, dw.id).filter((x) => x.id !== revId).map((x) => x.id);
    flags = flagDependents(repo, tx, r.d.projectId, olds, revId, 'drawingSuperseded', `${dw.d.sheet} ${prev?.d.label ?? '—'} → ${r.d.label}`);
  } else {
    set(r, status, note);
    if (dw.d.currentRevId === revId) { tx.update('drawing', dw.id, { currentRevId: undefined }); flags = flagDependents(repo, tx, r.d.projectId, [revId], revId, 'drawingWithdrawn', `${dw.d.sheet} ${r.d.label}`); }
  }
  return flags;
}

/* ---------- measurements ---------- */
export const measureRevs = (repo: Repo, id: string) => repo.list('measurementRev').filter((r) => r.d.measurementId === id).sort((a, b) => b.d.no - a.d.no);
export function parseEntry(label: string, raw: string, dim: 'length' | 'area' | 'volume', unit: string, s?: { name: string; marlaSqFt: string; kanalMarla: string }): MeasureEntry | { error: string; detail?: string } {
  if (!raw.trim()) return { label, raw: '', unit, value: null };
  const p = parseQuantity(raw, dim, unit === 'ftin' ? undefined : unit, s);
  if (!p.ok) return { error: p.error, detail: p.detail };
  return { label, raw: raw.trim(), unit: p.unit, value: `${p.value.n}${p.value.d === 1n ? '' : `/${p.value.d}`}`, ...(p.scale ? { scale: p.scale } : {}) };
}
export const entriesDiffer = (e: MeasureEntry[]) => new Set(e.filter((x) => x.value !== null).map((x) => x.value)).size > 1;
export function saveMeasurementRev(repo: Repo, tx: Tx, measurementId: string, d: Omit<MeasurementRev, 'no' | 'status' | 'projectId' | 'measurementId'>, base?: number): { row: Row<'measurementRev'>; flags: number } {
  const m = tx.read('measurement', measurementId); const prev = measureRevs(repo, measurementId);
  const last = prev[0];
  const row = tx.create('measurementRev', { ...d, projectId: m.d.projectId, measurementId, no: (last?.d.no ?? 0) + 1, status: 'draft' });
  if (last && last.d.status !== 'superseded') tx.update('measurementRev', last.id, { status: 'superseded' });
  tx.update('measurement', measurementId, { currentRevId: row.id }, base);
  const flags = last ? flagDependents(repo, tx, m.d.projectId, prev.map((r) => r.id), row.id, 'measurementRevised', `${m.d.item} ${m.d.label}: ${last.d.no} → ${row.d.no}`) : 0;
  return { row, flags };
}
/** Differing readings need an explicit working dimension and a reason. No average is ever offered. */
export function finalizeMeasurement(tx: Tx, revId: string, working?: MeasurementRev['working']) {
  const r = tx.read('measurementRev', revId);
  if (r.d.status !== 'draft') throw new RuleError('notDraft');
  if (!r.d.entries.length || r.d.entries.some((e) => e.value === null)) throw new RuleError('missingDimension');
  if (entriesDiffer(r.d.entries) && !(working && working.reason.trim())) throw new RuleError('needWorking');
  const w = working ?? { raw: r.d.entries[0]!.raw, unit: r.d.entries[0]!.unit, value: r.d.entries[0]!.value!, reason: '' };
  return tx.update('measurementRev', revId, { status: 'final', working: w });
}
export const workingValue = (r: Row<'measurementRev'>) => (r.d.status === 'final' ? (r.d.working?.value ?? null) : null);

/* ---------- orders ---------- */
export const STAGES: OrderStage[] = ['inquiry', 'awaitingMeasurement', 'designReview', 'depositPending', 'procurement', 'production', 'finishing', 'ready', 'partiallyDelivered', 'installed', 'completed', 'cancelled'];
export const orderHash = (o: Order) => quickHash(canonical(o.lines.map(({ status: _s, notes: _n, ...l }) => l)));
export function stageBlockers(repo: Repo, o: Row<'order'>, to: OrderStage): string[] {
  const out: string[] = [];
  if (STAGES.indexOf(to) >= STAGES.indexOf('production') && to !== 'cancelled') {
    for (const l of o.d.lines) if (l.needsMeasure && l.status !== 'cancelled') { const m = repo.live('measurementRev', l.measurementRevId); if (!m || m.d.status !== 'final') out.push(l.piece); }
    if (!o.d.approval) out.push('approval'); else if (o.d.approval.linesHash !== orderHash(o.d)) out.push('approvalStale');
  }
  return out;
}
export function setStage(repo: Repo, tx: Tx, id: string, stage: OrderStage, note = '') {
  const o = repo.get('order', id)!; const b = stageBlockers(repo, o, stage); if (b.length) throw new RuleError('stageBlocked', { items: b.filter((x) => !x.startsWith('approval')).join(', '), approval: b.some((x) => x.startsWith('approval')) ? 1 : 0 });
  return tx.update('order', id, { stage, log: [...o.d.log, { at: new Date().toISOString(), stage, note }] });
}
export function saveOrder(repo: Repo, tx: Tx, id: string, patch: Partial<Order>, base?: number) {
  const before = repo.get('order', id)!; const r = tx.update('order', id, patch, base);
  if (before.d.approval && r.d.approval && r.d.approval.linesHash !== orderHash(r.d) && !openFlags(repo, id).some((f) => f.d.reason === 'changedAfterApproval')) tx.create('flag', { projectId: r.d.projectId, targetId: id, sourceId: id, reason: 'changedAfterApproval', note: r.d.number, at: new Date().toISOString() });
  return r;
}
export function deliveredBy(repo: Repo, orderId: string) {
  const m = new Map<string, { delivered: number; accepted: number }>();
  for (const d of repo.list('delivery').filter((x) => x.d.orderId === orderId && !x.d.reversedBy && !x.d.reversalOf)) for (const l of d.d.lines) { const c = m.get(l.lineId) ?? { delivered: 0, accepted: 0 }; m.set(l.lineId, { delivered: c.delivered + l.delivered, accepted: c.accepted + l.accepted }); }
  return m;
}
export function fulfilment(repo: Repo, o: Row<'order'>) { const m = deliveredBy(repo, o.id); return o.d.lines.filter((l) => l.status !== 'cancelled').map((l) => { const x = m.get(l.id) ?? { delivered: 0, accepted: 0 }; return { line: l, ...x, outstanding: l.qty - x.delivered }; }); }
export function recordDelivery(repo: Repo, tx: Tx, orderId: string, d: { date: string; lines: { lineId: string; delivered: number; accepted: number; defects: string }[]; by: string; acknowledgement: string; note: string; installed?: boolean }) {
  const o = repo.get('order', orderId)!; const f = fulfilment(repo, o);
  const lines = d.lines.filter((l) => l.delivered > 0); if (!lines.length) throw new RuleError('nothingDelivered');
  for (const l of lines) {
    const x = f.find((y) => y.line.id === l.lineId);
    if (!x || !Number.isInteger(l.delivered) || !Number.isInteger(l.accepted) || l.accepted < 0) throw new RuleError('badQuantity');
    if (l.delivered > x.outstanding) throw new RuleError('overDelivery', { piece: x.line.piece, left: x.outstanding });
    if (l.accepted > l.delivered) throw new RuleError('badQuantity');
  }
  return tx.create('delivery', { projectId: o.d.projectId, orderId, ...d, lines });
}
/** Corrections never edit the original: they add a dated, linked reversal. */
export function reverse(repo: Repo, tx: Tx, type: 'txn' | 'delivery' | 'wagePay', id: string, note: string) {
  const r = repo.get(type, id)!; if (r.d.reversedBy || r.d.reversalOf) throw new RuleError('alreadyReversed');
  if (type === 'txn' && repo.list('txn').some((t) => (t.d.billId === id || t.d.refundOf === id) && !t.d.reversedBy && !t.d.reversalOf)) throw new RuleError('hasSettlement');
  const n = tx.create(type, { ...r.d, date: localDate(), note, reversalOf: id } as never); tx.update(type, id, { reversedBy: n.id } as never); return n;
}
/* ---------- designs and decisions ---------- */
export function decide(repo: Repo, tx: Tx, designId: string, kind: 'like' | 'reject' | 'changes' | 'approval', o: { by: string; date: string; note: string; scope?: string; evidence?: string }) {
  const d = repo.get('design', designId)!; if (!d.d.projectId) throw new RuleError('needProject');
  tx.create('decision', { projectId: d.d.projectId, targetId: designId, targetVersion: d.d.version, kind, ...o });
  if (kind === 'like') tx.update('design', designId, { selection: 'selected' });
  if (kind === 'reject') tx.update('design', designId, { selection: 'rejected' });
  if (kind === 'changes') { tx.update('design', designId, { selection: 'changes' }); tx.create('task', { projectId: d.d.projectId, title: d.d.name, note: o.note, targetId: designId }); }
  if (kind === 'approval') tx.update('design', designId, { authorised: true });
}
/* ---------- projects ---------- */
export function duplicateStructure(repo: Repo, tx: Tx, id: string, title: string) {
  const p = repo.get('project', id)!; const n = tx.create('project', { number: repo.nextNumber('P'), title, trade: p.d.trade, status: 'enquiry', site: '', currency: p.d.currency });
  const map = new Map<string, string>(); const zones = repo.list('zone', id);
  let left = zones.slice(); while (left.length) { const next = left.filter((z) => !z.d.parentId || map.has(z.d.parentId)); if (!next.length) break; for (const z of next) map.set(z.id, tx.create('zone', { projectId: n.id, name: z.d.name, kind: z.d.kind, ...(z.d.parentId ? { parentId: map.get(z.d.parentId)! } : {}) }).id); left = left.filter((z) => !map.has(z.id)); }
  return n;
}
/** Room inside room. This mark turns by itself in right-to-left text, and the PDF fonts have it. An arrow does neither. */
export function zonePath(repo: Repo, id: string | undefined): string { const out: string[] = []; const seen = new Set<string>(); let z = repo.get('zone', id); while (z && !seen.has(z.id)) { seen.add(z.id); out.unshift(z.d.name); z = repo.get('zone', z.d.parentId); } return out.join(' › '); }
export function subtree(repo: Repo, zoneId: string): Set<string> { const s = new Set([zoneId]); let n = 0; while (n !== s.size) { n = s.size; for (const z of repo.list('zone')) if (z.d.parentId && s.has(z.d.parentId)) s.add(z.id); } return s; }
/* ---------- trash ---------- */
export function restoreFromTrash(repo: Repo, tx: Tx, id: string): 'original' | 'inbox' {
  tx.restore(id); const r = repo.rows.get(id)!;
  if (r.type !== 'clip') { const p = (r.d as { projectId?: string }).projectId; const pr = p ? repo.rows.get(p) : null; if (pr?.deletedAt) tx.restore(pr.id); return 'original'; }
  const links = [...repo.rows.values()].filter((l) => l.type === 'link' && (l.d as Link).clipId === id && !l.deletedAt) as Row<'link'>[];
  const alive = links.filter((l) => repo.live('project', l.d.projectId)); for (const l of links) if (!alive.includes(l)) tx.trash(l.id); else if (l.d.zoneId && !repo.live('zone', l.d.zoneId)) tx.update('link', l.id, { zoneId: undefined });
  return alive.length || !links.length ? 'original' : 'inbox';
}
const OWNED: Partial<Record<string, string[]>> = { clip: ['link', 'annotation', 'privateNote', 'history', 'design'], drawing: ['drawingRev'], measurement: ['measurementRev'], order: ['delivery'], cutlist: ['cutlistRev', 'layout'], boq: ['boqRev'], quote: ['quoteRev'], material: ['rate', 'privateNote'], party: ['privateNote'], zone: ['link'], employee: ['attendance', 'wagePay'] };
/** What a purge would remove along with the record, and what still depends on it and so blocks the purge. */
export function purgePlan(repo: Repo, ids: string[]): { remove: Row[]; blockers: Row[] } {
  const rm = new Map<string, Row>(); const q = ids.map((i) => repo.rows.get(i)).filter((r): r is Row => !!r);
  for (const r of q) { if (rm.has(r.id)) continue; rm.set(r.id, r);
    for (const x of repo.rows.values()) { if (rm.has(x.id) || x.type === 'tomb' || x.type === 'clash') continue; const pid = (x.d as { projectId?: string }).projectId; if (r.type === 'project' ? pid === r.id : x.type === 'flag' ? refsOf(x.d).has(r.id) : OWNED[r.type]?.includes(x.type) && refsOf(x.d).has(r.id)) q.push(x); } }
  const blockers = new Map<string, Row>();
  for (const x of repo.rows.values()) if (!rm.has(x.id) && x.type !== 'history' && x.type !== 'clash' && x.type !== 'tomb' && x.type !== 'link') for (const id of refsOf(x.d)) if (rm.has(id)) blockers.set(x.id, x);
  return { remove: [...rm.values()], blockers: [...blockers.values()] };
}
export function purge(repo: Repo, tx: Tx, ids: string[]) { const p = purgePlan(repo, ids); if (p.blockers.length) throw new RuleError('stillUsed', { n: p.blockers.length }); if (p.remove.some((r) => r.type === 'clip' && (r.d as Clip).protected)) throw new RuleError('protected'); for (const r of p.remove) tx.purge(r.id); return p.remove.length; }
