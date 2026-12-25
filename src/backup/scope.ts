import { type Link, refsOf, type Row } from '../core/schema';
import { isAssetRef, isId, typeOfId } from '../core/id';
const pidOf = (r: Row) => (r.type === 'project' ? r.id : (r.d as { projectId?: string }).projectId);
/**
 * One project and what it needs. Shared contacts and materials come along without their private notes, their
 * history, or prices recorded for other work. Anything else is listed as an external id, never as content.
 */
export function projectRows(all: Row[], projectId: string): { rows: Row[]; external: string[] } {
  const byId = new Map(all.map((r) => [r.id, r]));
  const linksOf = new Map<string, Set<string>>();
  for (const r of all) if (r.type === 'link') { const l = r.d as Link; (linksOf.get(l.clipId) ?? linksOf.set(l.clipId, new Set()).get(l.clipId)!).add(l.projectId); }
  const own = (id: string) => { const s = linksOf.get(id); return !!s && s.size === 1 && s.has(projectId); };
  const take = new Map<string, Row>();
  for (const r of all) {
    if (r.type === 'settings' || r.type === 'savedFilter') continue;
    if (r.type === 'history') {
      const h = r.d as { targetId: string; projectId?: string };
      if (own(h.targetId) || (h.projectId === projectId && typeOfId(h.targetId) !== 'clip')) take.set(r.id, r);
    } else if (pidOf(r) === projectId) take.set(r.id, r);
  }
  const DEP = new Set(['party', 'material', 'clip', 'folder', 'rate', 'design']);
  const external = new Set<string>();
  const queue = [...take.values()];
  while (queue.length) {
    const r = queue.pop()!;
    for (const id of refsOf(r.d)) {
      if (!isId(id) || take.has(id)) continue;
      const t = byId.get(id);
      const foreign = t && pidOf(t) && pidOf(t) !== projectId;
      if (t && DEP.has(t.type) && !foreign) { take.set(id, t); queue.push(t); } else external.add(id);
    }
  }
  return { rows: [...take.values()], external: [...external].sort() };
}
export function assetsOf(rows: Row[]): Set<string> { const s = new Set<string>(); for (const r of rows) for (const x of refsOf(r.d)) if (isAssetRef(x)) s.add(x); return s; }
