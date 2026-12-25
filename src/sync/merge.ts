/**
 * Joins what two devices hold. Pure: rows in, one atomic change out.
 *
 * Every record carries `v`, the changes of each device it contains. A version that contains everything the other one does is newer. When neither does,
 * both devices changed the record: one version is used, the other is kept beside it as a `clash` record. Both devices reach the same result by themselves,
 * whichever merges first, because every choice here depends only on the two versions and never on this device, its clock or its language.
 */
import { type Clash, contentHash, DEFAULT_SETTINGS, type Drawing, type DrawingRev, type Link, type Measurement, type MeasurementRev, type Quote, refsOf, type Row, type Settings, type Tomb, type Vec, type Zone } from '../core/schema';
import { newId, type RecType } from '../core/id';
import { canonical, quickHash } from '../core/hash';

/** True when `a` contains every change that `b` contains. */
export const covers = (a: Vec | undefined, b: Vec | undefined) => Object.entries(b ?? {}).every(([k, n]) => (a?.[k] ?? 0) >= n);
export const joinVec = (a: Vec | undefined, b: Vec | undefined): Vec => { const o: Vec = { ...a }; for (const [k, n] of Object.entries(b ?? {})) o[k] = Math.max(o[k] ?? 0, n); return o; };
const sameVec = (a: Vec | undefined, b: Vec | undefined) => covers(a, b) && covers(b, a);
/** The same id for the same event on every device. */
export const stableId = (type: RecType, seed: string) => { const A = '0123456789abcdefghjkmnpqrstvwxyz'; let s = ''; for (let i = 0; s.length < 20; i++) { let n = parseInt(quickHash(`${i}|${seed}`), 36); for (let k = 0; k < 7 && s.length < 20; k++) { s += A[n % 32]; n = Math.floor(n / 32); } } return newId(type).slice(0, 4) + s; };

/** What belongs to one device and is never taken from the other. */
const OWN_SETTINGS = ['lang', 'theme', 'textSize', 'density', 'shortcuts', 'blurPrivate', 'setupDone', 'remindDays', 'remindChanges', 'videoMinutes'] as const;
const NUMBERED = new Set<RecType>(['project', 'order', 'quote']);
/** Records that belong to another one and go with it without a marker of their own. */
const FOLLOWS = new Set<RecType>(['history', 'clash']);

export interface MergeInput { local: Row[]; incoming: Row[]; /** first connection, or after a backup was restored: nothing is deleted because the other side deleted it */ join?: boolean }
export interface MergeResult {
  /** `mine`: made by this merge. The engine marks these as changes of this device. */
  puts: { row: Row; expect: number; mine: boolean }[]; dels: string[];
  added: number; updated: number; removed: number; clashes: number;
}
type R<T extends RecType> = Row<T>;
const num = (r: Row) => (r.d as { number?: string }).number ?? '';
const later = (a: string, b: string) => (a > b ? a : b);
const union = (a: string[], b: string[]) => [...a, ...b.filter((x) => !a.includes(x))];

export function mergeDevices({ local, incoming, join = false }: MergeInput): MergeResult {
  const L = new Map(local.map((r) => [r.id, r])), out = new Map(L), mine = new Set<string>(), arrived = new Set<string>();
  const tombs = new Map<string, Row[]>(), addTomb = (t: Row) => { const k = (t.d as Tomb).of; tombs.set(k, [...(tombs.get(k) ?? []), t]); };
  for (const r of L.values()) if (r.type === 'tomb') addTomb(r);
  const stat = { added: 0, updated: 0, clashes: 0 };
  /** Puts changed content in place. Content that is made here is the same on both devices, so it may safely be marked as a change of this one. */
  const change = (r: Row, d: Partial<Row>) => { const n: Row = { ...r, ...d, rev: r.rev + 1, lin: [...r.lin, r.h].slice(-60) }; n.h = contentHash(n); out.set(n.id, n); mine.add(n.id); return n; };
  const note = (seed: string, d: Clash) => {
    const id = stableId('clash', seed); if (out.has(id)) return; const r: Row<'clash'> = { id, type: 'clash', rev: 1, createdAt: d.at, updatedAt: d.at, deletedAt: null, h: '', lin: [], d: JSON.parse(JSON.stringify(d)) as Clash };
    r.h = contentHash(r); out.set(id, r); mine.add(id); stat.clashes++;
  };
  const pid = (r: Row) => { const p = r.type === 'project' ? r.id : (r.d as { projectId?: string }).projectId; return p ? { projectId: p } : {}; };

  /* ---------- 1. one record on both sides ---------- */
  const settle = (l: Row, r: Row): Row => {
    if (l.type === 'settings') return settleSettings(l as R<'settings'>, r as R<'settings'>, note);
    const v = joinVec(l.v, r.v);
    if (l.h === r.h && l.type === r.type) return sameVec(l.v, v) ? l : { ...l, v };
    const newer = covers(r.v, l.v), older = covers(l.v, r.v);
    if (older && !newer) return l;
    if (newer && !older) return { ...r, rev: Math.max(r.rev, l.rev + 1) };
    // Changed on both. A live record is preferred to one in the trash, then the later change.
    const rank = (x: Row) => `${(x.d as Clash).done && x.type === 'clash' ? 1 : 0}${x.deletedAt ? 0 : 1}|${x.updatedAt}|${x.h}`;
    const [w, x] = rank(l) >= rank(r) ? [l, r] : [r, l];
    const d = { ...w.d } as Record<string, unknown>, o = x.d as unknown as Record<string, unknown>;
    for (const k of ['revIds', 'issuedRevIds']) if (Array.isArray(d[k]) && Array.isArray(o[k])) d[k] = union(d[k] as string[], o[k] as string[]);
    if (typeof d.uses === 'number' && typeof o.uses === 'number') d.uses = Math.max(d.uses, o.uses);
    const n: Row = { ...w, d: d as unknown as Row['d'], v, rev: Math.max(l.rev, r.rev) + 1, lin: [...new Set([...w.lin, ...x.lin, l.h, r.h])].slice(-60) }; n.h = contentHash(n);
    const plain = (y: Row) => canonical({ ...(y.d as object), uses: 0, revIds: 0, issuedRevIds: 0 });
    if (w.type !== 'clash' && (plain(w) !== plain(x) || !!w.deletedAt !== !!x.deletedAt)) note(`edited|${w.id}|${x.h}|${canonical(v)}`, { targetId: w.id, targetType: w.type, ...pid(w), kind: 'edited', at: x.updatedAt, other: { d: x.d, deleted: !!x.deletedAt } });
    return n;
  };

  /* ---------- 2. records and permanent deletions ---------- */
  const doomed = new Map<string, Row>();
  /** A deletion counts only for what the deleting device had seen. */
  const buried = (id: string, v: Vec | undefined) => !join && (tombs.get(id) ?? []).some((t) => covers(t.v, v));
  const incomingTombs = incoming.filter((r) => r.type === 'tomb'); for (const t of incomingTombs) if (!L.has(t.id)) addTomb(t);
  const kept = new Set<string>();
  for (const r of incoming) {
    if (r.type === 'tomb') continue;
    const l = L.get(r.id);
    if (l) { const n = settle(l, r); if (n !== l) { out.set(r.id, n); if (n.h !== l.h) { arrived.add(r.id); stat.updated++; } } continue; }
    if (tombs.has(r.id)) { if (buried(r.id, r.v)) { doomed.set(r.id, r); continue; } kept.add(r.id); }
    out.set(r.id, r); arrived.add(r.id); stat.added++;
  }
  for (const t of incomingTombs) {
    const id = (t.d as Tomb).of, l = L.get(id), x = out.get(id); if (!l || !x) continue; // two markers for one record: settled by the first
    if (buried(id, x.v)) { doomed.set(id, x); out.delete(id); arrived.delete(id); } else kept.add(id);
  }
  /* A record that one device deleted for good while the other, not knowing, tied new work to it comes back: work without its project would be invisible. */
  const queue = [...out.values()].filter((r) => r.type !== 'tomb' && r.type !== 'settings' && !FOLLOWS.has(r.type) && r.type !== 'flag');
  const back = new Set<string>();
  while (queue.length && doomed.size) {
    const m = queue.pop()!;
    for (const id of refsOf(m.d)) { const x = doomed.get(id); if (!x || (!back.has(m.id) && (tombs.get(id) ?? []).some((t) => covers(t.v, m.v)))) continue; doomed.delete(id); back.add(id); kept.add(id); out.set(id, { ...x, rev: Math.max(x.rev, (L.get(id)?.rev ?? 0) + 1) }); mine.add(id); queue.push(x); }
  }
  for (const id of kept) { const r = out.get(id)!; if (join) { out.set(id, { ...r, rev: r.rev + 1 }); mine.add(id); } else if (!FOLLOWS.has(r.type)) note(`kept|${id}|${(tombs.get(id) ?? []).map((t) => t.id).sort()[0]}`, { targetId: id, targetType: r.type, ...pid(r), kind: 'kept', at: r.updatedAt }); }
  for (const [of, ts] of tombs) for (const t of ts) { if (out.has(of)) out.delete(t.id); else if (!out.has(t.id)) out.set(t.id, t); }
  for (const r of [...out.values()]) if (FOLLOWS.has(r.type)) { const id = (r.d as { targetId: string }).targetId; if (!out.has(id) && tombs.has(id)) { out.delete(r.id); arrived.delete(r.id); } }

  /* ---------- 3. what must agree between records ---------- */
  if (arrived.size || back.size) repair(out, arrived, change, note, pid);

  const puts: MergeResult['puts'] = [], dels: string[] = [];
  for (const [id, r] of out) { const l = L.get(id); if (l !== r) puts.push({ row: r, expect: l?.rev ?? 0, mine: mine.has(id) }); }
  for (const id of L.keys()) if (!out.has(id)) dels.push(id);
  // The store and the open pages take a version only when its number grows.
  for (const p of puts) if (p.expect && p.row.rev <= p.expect) p.row = { ...p.row, rev: p.expect + 1 };
  return { puts, dels, ...stat, removed: dels.filter((id) => !['tomb', 'history', 'clash'].includes(L.get(id)!.type)).length };
}

function settleSettings(l: R<'settings'>, r: R<'settings'>, note: (seed: string, d: Clash) => void): Row {
  const v = joinVec(l.v, r.v), own = Object.fromEntries(OWN_SETTINGS.map((k) => [k, l.d[k]])) as Partial<Settings>;
  const make = (d: Settings): Row => { const x = JSON.parse(JSON.stringify(d)) as Settings; if (canonical(x) === canonical(l.d)) return sameVec(l.v, v) ? l : { ...l, v }; const n: Row = { ...l, d: x, v, rev: Math.max(l.rev, r.rev) + 1, updatedAt: later(l.updatedAt, r.updatedAt), lin: [...l.lin, l.h].slice(-60) }; n.h = contentHash(n); return n; };
  if (!l.d.setupDone && r.d.setupDone) return make({ ...l.d, ...r.d }); // a new device starts like the one in use
  if (covers(l.v, r.v) || !r.d.setupDone) return make(l.d);
  if (covers(r.v, l.v)) return make({ ...l.d, ...r.d, ...own });
  const [w, x] = `${l.updatedAt}|${l.h}` >= `${r.updatedAt}|${r.h}` ? [l, r] : [r, l], d = { ...l.d, ...w.d, ...own } as unknown as Record<string, unknown>, wd = w.d as unknown as Record<string, unknown>, xd = x.d as unknown as Record<string, unknown>, def = DEFAULT_SETTINGS as unknown as Record<string, unknown>;
  const lost: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(wd), ...Object.keys(xd)])) { if ((OWN_SETTINGS as readonly string[]).includes(k)) continue; const a = canonical(wd[k]), b = canonical(xd[k]), z = canonical(def[k]); if (a === b) continue; if (a === z) d[k] = xd[k]; else if (b !== z && (k === 'business' || k === 'scales')) lost[k] = xd[k]; }
  if (Object.keys(lost).length) note(`settings|${[canonical(wd.business), canonical(xd.business), canonical(wd.scales), canonical(xd.scales)].sort().join('|')}`, { targetId: l.id, targetType: 'settings', kind: 'edited', at: x.updatedAt, other: { d: lost, deleted: false } });
  return make(d as unknown as Settings);
}

/** Two devices can each be right and still not fit together. Everything here is decided from the records alone, so both devices decide alike. */
function repair(out: Map<string, Row>, arrived: Set<string>, change: (r: Row, d: Partial<Row>) => Row, note: (seed: string, d: Clash) => void, pid: (r: Row) => { projectId?: string }) {
  const all = <T extends RecType>(t: T) => [...out.values()].filter((r) => r.type === t) as R<T>[];
  const first = (a: Row, b: Row) => (`${a.createdAt}|${a.id}` < `${b.createdAt}|${b.id}` ? -1 : 1);
  const group = <T extends Row>(l: T[], key: (r: T) => string | undefined) => { const m = new Map<string, T[]>(); for (const r of l) { const k = key(r); if (k) m.set(k, [...(m.get(k) ?? []), r]); } return m; };
  const touched = (l: Row[]) => l.length > 1 && l.some((r) => arrived.has(r.id));
  // The same number given out on both devices. An issued quotation keeps its number: the client has it on paper.
  for (const t of ['project', 'order', 'quote'] as const) {
    const rows = all(t) as Row[]; if (!NUMBERED.has(t)) continue; const used = new Set(rows.map(num)); const held = (r: Row) => t === 'quote' && !!(r.d as Quote).revIds?.length;
    for (const [n, l] of [...group(rows, num)].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      if (!touched(l)) continue; const [keep, ...rest] = l.sort((a, b) => Number(held(b)) - Number(held(a)) || first(a, b));
      for (const r of rest) { let now = n; if (!held(r)) { let i = 2; while (used.has(`${n}-${i}`)) i++; now = `${n}-${i}`; used.add(now); change(r, { d: { ...r.d, number: now } as Row['d'] }); } note(`number|${keep!.id}|${r.id}`, { targetId: r.id, targetType: t, ...pid(r), kind: 'number', at: r.createdAt, was: n, now }); }
    }
  }
  // One drawing sheet has one issued revision.
  const revs = group(all('drawingRev').filter((r) => !r.deletedAt), (r) => r.d.drawingId);
  for (const dw of all('drawing')) {
    const l = revs.get(dw.id) ?? []; if (!arrived.has(dw.id) && !l.some((r) => arrived.has(r.id))) continue;
    const issued = l.filter((r) => r.d.status === 'issued').sort((a, b) => (`${a.d.issuedAt ?? ''}|${a.id}` > `${b.d.issuedAt ?? ''}|${b.id}` ? -1 : 1)), cur = issued.find((r) => r.id === dw.d.currentRevId) ?? issued[0];
    for (const r of issued) if (r !== cur) { change(r, { d: { ...r.d, status: 'superseded', log: [...r.d.log, { at: cur!.d.issuedAt ?? cur!.updatedAt, status: 'superseded', note: `${dw.d.sheet} ${cur!.d.label}` }] } as DrawingRev }); note(`issue|${dw.id}|${[r.id, cur!.id].sort().join()}`, { targetId: dw.id, targetType: 'drawing', ...pid(dw), kind: 'twice', at: r.d.issuedAt ?? r.updatedAt, was: r.d.label, now: cur!.d.label }); }
    if ((dw.d.currentRevId ?? undefined) !== cur?.id) { const d = { ...dw.d } as Drawing; if (cur) d.currentRevId = cur.id; else delete d.currentRevId; change(out.get(dw.id)!, { d }); }
  }
  // One measurement has one revision that is not superseded.
  const ms = group(all('measurementRev'), (r) => r.d.measurementId);
  for (const m of all('measurement')) { const l = ms.get(m.id) ?? []; if (!l.some((r) => arrived.has(r.id)) || !l.some((r) => r.id === (m.d as Measurement).currentRevId)) continue; for (const r of l) if (r.id !== m.d.currentRevId && r.d.status !== 'superseded') change(r, { d: { ...r.d, status: 'superseded' } as MeasurementRev }); }
  // Money and goods taken back once are taken back once, even when both devices did it.
  for (const t of ['txn', 'delivery', 'wagePay'] as const) for (const [of, l] of group(all(t).filter((r) => !r.deletedAt) as Row[], (r) => (r.d as { reversalOf?: string }).reversalOf)) {
    if (!touched(l) && !(l.length > 1 && arrived.has(of))) continue; const src = out.get(of), keep = l.find((r) => r.id === (src?.d as { reversedBy?: string } | undefined)?.reversedBy) ?? l.sort(first)[0]!;
    for (const r of l) if (r !== keep) { change(r, { deletedAt: r.updatedAt }); note(`reversal|${of}|${r.id}`, { targetId: of, targetType: t, ...pid(r), kind: 'twice', at: r.updatedAt }); }
  }
  // The same item placed twice in the same project.
  for (const l of group(all('link').filter((r) => !r.deletedAt), (r) => `${(r.d as Link).clipId}|${(r.d as Link).projectId}|${(r.d as Link).zoneId ?? ''}|${(r.d as Link).folderId ?? ''}|${(r.d as Link).orderId ?? ''}`).values()) if (touched(l)) for (const r of l.sort(first).slice(1)) change(r, { deletedAt: r.updatedAt });
  // A room moved into another on each device can end up inside itself.
  for (const t of ['zone', 'folder'] as const) for (const r of all(t)) { if (!arrived.has(r.id)) continue; const seen = new Set<string>(); let c: Row | undefined = out.get(r.id); while (c && !seen.has(c.id)) { seen.add(c.id); c = out.get((c.d as Zone).parentId ?? ''); } if (!c) continue; const loop: Row[] = [c]; for (let x = out.get((c.d as Zone).parentId!)!; x.id !== c.id; x = out.get((x.d as Zone).parentId!)!) loop.push(x); const cut = loop.sort((a, b) => (a.id < b.id ? -1 : 1))[0]!, d = { ...cut.d } as Zone; delete d.parentId; change(cut, { d }); }
}
