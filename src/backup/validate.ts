import { type Drawing, type DrawingRev, refsOf, type Row, rowShapeOk, type Tomb, type Zone, contentHash } from '../core/schema';
import { isAssetRef, isId, PREFIX, typeOfId } from '../core/id';
/** Relationship invariants. Returns problems; an empty list means the set may become the active dataset. */
export function validateRows(rows: Row[], assets: Set<string>, external: Set<string> = new Set()): string[] {
  const bad: string[] = [], ids = new Map<string, Row>();
  const push = (s: string) => { if (bad.length < 20) bad.push(s); };
  for (const r of rows) {
    if (!rowShapeOk(r) || !(r.type in PREFIX) || typeOfId(r.id) !== r.type) { push('recordShape'); continue; }
    if (ids.has(r.id)) push(`duplicateId:${r.id}`);
    if (contentHash(r) !== r.h) push(`recordHash:${r.id}`);
    ids.set(r.id, r);
  }
  const gone = new Set(rows.filter((r) => r.type === 'tomb').map((r) => (r.d as Tomb).of));
  for (const r of rows) for (const x of refsOf(r.d)) {
    if (isAssetRef(x)) { if (!assets.has(x)) push(`missingAsset:${r.id}`); }
    else if (isId(x) && !ids.has(x) && !gone.has(x) && !external.has(x)) push(`missingLink:${r.id}→${x}`);
  }
  const issuedBy = new Map<string, string[]>();
  for (const r of rows) if (r.type === 'drawingRev' && !r.deletedAt && (r.d as DrawingRev).status === 'issued') { const k = (r.d as DrawingRev).drawingId; issuedBy.set(k, [...(issuedBy.get(k) ?? []), r.id]); }
  for (const r of rows) {
    if (r.type === 'zone' || r.type === 'folder') { const seen = new Set<string>(); let c: Row | undefined = r; while (c) { if (seen.has(c.id)) { push(`cycle:${r.id}`); break; } seen.add(c.id); c = ids.get((c.d as Zone).parentId ?? ''); } }
    if (r.type === 'drawing') {
      const cur = (r.d as Drawing).currentRevId;
      const issued = issuedBy.get(r.id) ?? [];
      if (issued.length > 1 || (cur ?? undefined) !== issued[0]) push(`currentIssue:${r.id}`);
    }
  }
  return bad;
}
