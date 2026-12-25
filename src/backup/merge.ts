import { refsOf, remap, type Row, contentHash, type Tomb } from '../core/schema';
import { newId, type RecType } from '../core/id';
import type { Batch } from '../storage/driver';
import { canonical } from '../core/hash';
export type Resolution = 'local' | 'incoming' | 'both';
export interface Conflict { id: string; type: RecType; kind: 'edited' | 'deletedThere' | 'deletedHere'; local: Row; incoming: Row; allowBoth: boolean }
export interface NumberClash { id: string; type: RecType; number: string; localId: string; suggest: string }
export interface MergePlan { add: Row[]; same: number; update: { row: Row; base: number }[]; localNewer: number; conflicts: Conflict[]; clashes: NumberClash[] }
const NUMBERED = new Set<RecType>(['project', 'order', 'quote']);
const NEVER_DOUBLE = new Set<RecType>(['txn', 'delivery', 'link', 'flag', 'tomb', 'decision', 'measurementRev', 'drawingRev', 'quoteRev', 'boqRev', 'cutlistRev', 'issuedDoc', 'history', 'employee', 'attendance', 'wagePay', 'clash']);
const same = (a: Row, b: Row) => a.rev === b.rev && a.type === b.type && !!a.deletedAt === !!b.deletedAt && canonical(a.d) === canonical(b.d);
const numberOf = (r: Row) => (r.d as { number?: string }).number ?? '';

export function planMerge(localRows: Iterable<Row>, incoming: Row[]): MergePlan {
  const local = new Map<string, Row>(), tombs = new Map<string, Row>(), numbers = new Map<string, string>();
  for (const r of localRows) { local.set(r.id, r); if (r.type === 'tomb') tombs.set((r.d as Tomb).of, r); if (NUMBERED.has(r.type) && numberOf(r)) numbers.set(`${r.type}|${numberOf(r)}`, r.id); }
  const p: MergePlan = { add: [], same: 0, update: [], localNewer: 0, conflicts: [], clashes: [] };
  for (const r of incoming) {
    if (r.type === 'settings') continue;
    const l = local.get(r.id);
    if (r.type === 'tomb' && !l) {
      const victim = local.get((r.d as Tomb).of);
      if (victim) { p.conflicts.push({ id: r.id, type: victim.type, kind: 'deletedThere', local: victim, incoming: r, allowBoth: false }); continue; }
    }
    if (!l) {
      const t = tombs.get(r.id);
      if (t) p.conflicts.push({ id: r.id, type: r.type, kind: 'deletedHere', local: t, incoming: r, allowBoth: false });
      else p.add.push(r);
    } else if (same(l, r) || l.h === r.h) p.same++;
    else if (r.lin.includes(l.h)) p.update.push({ row: r, base: l.rev });
    else if (l.lin.includes(r.h)) p.localNewer++;
    else p.conflicts.push({ id: r.id, type: r.type, kind: 'edited', local: l, incoming: r, allowBoth: !NEVER_DOUBLE.has(r.type) });
  }
  const used = new Set(numbers.keys());
  for (const r of [...p.add, ...p.update.map((u) => u.row)]) {
    if (!NUMBERED.has(r.type) || !numberOf(r)) continue;
    const k = `${r.type}|${numberOf(r)}`, owner = numbers.get(k);
    if (owner && owner !== r.id) { let i = 2; while (used.has(`${r.type}|${numberOf(r)}-${i}`)) i++; used.add(`${r.type}|${numberOf(r)}-${i}`); p.clashes.push({ id: r.id, type: r.type, number: numberOf(r), localId: owner, suggest: `${numberOf(r)}-${i}` }); }
    used.add(k);
  }
  return p;
}
/** Pure: turns the plan and the operator's explicit choices into one atomic batch. Throws while a choice is missing. */
export function mergeBatch(plan: MergePlan, choice: Record<string, Resolution>, renumber: Record<string, string>, now = new Date().toISOString()): Batch & { rows: Row[] } {
  const puts: Batch['puts'] = [], dels: string[] = [], ids = new Map<string, string>();
  for (const c of plan.conflicts) {
    const r = choice[c.id];
    if (!r || (r === 'both' && !c.allowBoth)) throw new Error('UnresolvedConflict');
    if (r === 'both') ids.set(c.id, newId(c.type));
  }
  const bump = (r: Row, base: Row, from: Row): Row => ({ ...r, rev: Math.max(base.rev, from.rev) + 1, updatedAt: now, lin: [...new Set([...base.lin, ...from.lin, base.h, from.h])].filter((h) => h !== r.h).slice(-60) });
  const number = (r: Row): Row => { const n = renumber[r.id]; if (!n) return r; const d = { ...r.d, number: n } as Row['d']; const x = { ...r, d, rev: r.rev + 1, lin: [...r.lin, r.h] }; return { ...x, h: contentHash(x) }; };
  const relink = (r: Row): Row => { if (!ids.size || ![...refsOf(r.d)].some((x) => ids.has(x))) return r; const x = { ...r, d: remap(r.d, ids), rev: r.rev + 1, lin: [...r.lin, r.h] }; return { ...x, h: contentHash(x) }; };
  for (const r of plan.add) puts.push({ row: number(relink(r)), expect: 0 });
  for (const u of plan.update) puts.push({ row: number(u.row), expect: u.base });
  for (const c of plan.conflicts) {
    const pick = choice[c.id]!;
    if (c.kind === 'deletedThere') { if (pick === 'incoming') { puts.push({ row: c.incoming, expect: 0 }); dels.push(c.local.id); } continue; }
    if (c.kind === 'deletedHere') { if (pick === 'incoming') { puts.push({ row: c.incoming, expect: 0 }); dels.push(c.local.id); } continue; }
    if (pick === 'both') { const d = remap(c.incoming.d, ids) as Row['d']; const n = numberOf(c.incoming); if (NUMBERED.has(c.type) && n) (d as { number: string }).number = `${n}-2`; const x = { ...c.incoming, id: ids.get(c.id)!, d, rev: 1, lin: [] }; puts.push({ row: { ...x, h: contentHash(x) }, expect: 0 }); puts.push({ row: bump(c.local, c.local, c.incoming), expect: c.local.rev }); }
    else puts.push({ row: bump(pick === 'local' ? c.local : c.incoming, c.local, c.incoming), expect: c.local.rev });
  }
  return { puts, dels, rows: puts.map((p) => p.row) };
}
